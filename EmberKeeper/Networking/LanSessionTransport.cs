using System;
using System.Buffers;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Net.Security;
using System.Security.Authentication;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;

namespace EmberKeeper.Networking;

/// <summary>Сетевые сообщения клиента и сервера. Формат транспорта: UTF-8 JSON, одно сообщение на строку.</summary>
public sealed class LanWireMessage
{
    public string Type { get; set; } = "";
    public string? JoinCode { get; set; }
    public string? ResumeToken { get; set; }
    public string? SessionId { get; set; }
    public string? PlayerId { get; set; }
    public string? DisplayName { get; set; }
    public string? SenderName { get; set; }
    public string? Text { get; set; }
    public string? Channel { get; set; }
    public string? RecipientPlayerId { get; set; }
    public string? CharacterId { get; set; }
    public string? Field { get; set; }
    public string? ValueJson { get; set; }
    public string? Error { get; set; }
    public string? PrivacyNotice { get; set; }
    public CharacterEditMode? EditMode { get; set; }
    public PlayerSessionSnapshot? Snapshot { get; set; }
    /// <summary>Лист, назначенный именно этому игроку. Не рассылается остальным участникам.</summary>
    public PlayerVisibleCharacter? Character { get; set; }
    public IReadOnlyList<ConnectedPlayerInfo>? Players { get; set; }
    public DateTimeOffset? SentAt { get; set; }
}

public sealed record ConnectedPlayerInfo(string Id, string DisplayName, DateTimeOffset JoinedAt);
public sealed record SessionChatReceived(
    string SenderId,
    string SenderName,
    string Channel,
    string? RecipientPlayerId,
    string Text,
    DateTimeOffset SentAt);
public sealed record SessionCharacterUpdateRequested(
    string PlayerId,
    string PlayerName,
    CharacterField Field,
    string CharacterId,
    string ValueJson);

/// <summary>
/// LAN-хост с авторитетной проверкой входящих действий игроков.
/// Внешняя модель кампании не сериализуется: игроки получают только явно опубликованный безопасный снимок.
/// </summary>
public sealed class LanSessionHost : IAsyncDisposable
{
    public const int DefaultPort = 36741;
    // Client-to-host commands stay small. Server-to-player snapshots may include a capped map image.
    public const int MaxMessageBytes = 64 * 1024;
    public const int MaxServerMessageBytes = 2 * 1024 * 1024;
    public const int MaxChatLength = 2000;
    public const int MaxPlayers = 12;
    private const int MaxPendingConnections = 24;
    private const int ResumeWindowMinutes = 5;
    private const int PeerIdleTimeoutSeconds = 75;
    private const int MaxResumeCredentials = MaxPlayers * 4;

    private readonly ConcurrentDictionary<string, Peer> _peers = new();
    private readonly ConcurrentDictionary<string, ResumeCredential> _resumeCredentials = new();
    private readonly HashSet<string> _resumeConnecting = new(StringComparer.Ordinal);
    private readonly object _resumeSync = new();
    private readonly ConcurrentDictionary<string, string> _characterAssignments = new();
    private readonly ConcurrentDictionary<string, PlayerVisibleCharacter> _playerCharacterSnapshots = new();
    private readonly ConcurrentDictionary<string, string> _mapBackgroundSent = new();
    private readonly ConcurrentDictionary<string, Task> _connectionTasks = new();
    private readonly SemaphoreSlim _connectionGate = new(MaxPendingConnections, MaxPendingConnections);
    private readonly SemaphoreSlim _playerSlots = new(MaxPlayers, MaxPlayers);
    private readonly string _sessionId = Guid.NewGuid().ToString("N");
    private readonly string _sessionName;
    private readonly object _snapshotLock = new();
    private TcpListener? _listener;
    private CancellationTokenSource? _shutdown;
    private X509Certificate2? _certificate;
    private Task? _acceptTask;
    private PlayerSessionSnapshot? _snapshot;
    private volatile CharacterEditMode _editMode = CharacterEditMode.FullAccess;
    private string _pairingCode = "";

    private sealed record ResumeCredential(byte[] TokenHash, DateTimeOffset ExpiresAt);

    public LanSessionHost(string sessionName)
    {
        _sessionName = string.IsNullOrWhiteSpace(sessionName) ? "Игровая сессия" : sessionName.Trim();
    }

    public event Action<IReadOnlyList<ConnectedPlayerInfo>>? PlayersChanged;
    public event Action<SessionChatReceived>? ChatReceived;
    public event Action<SessionCharacterUpdateRequested>? CharacterUpdateRequested;
    public Func<SessionCharacterUpdateRequested, Task<bool>>? CharacterUpdateHandler { get; set; }

    public bool IsRunning => _listener != null;
    public int Port { get; private set; }
    public string SessionId => _sessionId;
    public string PairingCode => _pairingCode;
    /// <summary>SHA-256 отпечаток временного сертификата текущего хоста.</summary>
    public string CertificateFingerprint { get; private set; } = "";
    public CharacterEditMode EditMode => _editMode;
    public IReadOnlyList<ConnectedPlayerInfo> ConnectedPlayers => GetPlayers();

    public static IReadOnlyList<string> GetLocalIPv4Addresses()
    {
        try
        {
            return NetworkInterface.GetAllNetworkInterfaces()
                .Where(n => n.OperationalStatus == OperationalStatus.Up &&
                            n.NetworkInterfaceType != NetworkInterfaceType.Loopback)
                .SelectMany(n => n.GetIPProperties().UnicastAddresses)
                .Where(a => a.Address.AddressFamily == AddressFamily.InterNetwork &&
                            IsPrivateIPv4(a.Address))
                .Select(a => a.Address.ToString())
                .Distinct(StringComparer.Ordinal)
                .OrderBy(a => a, StringComparer.Ordinal)
                .ToArray();
        }
        catch
        {
            return Array.Empty<string>();
        }
    }

    private static X509Certificate2 CreateSessionCertificate()
    {
        using var rsa = RSA.Create(2048);
        var request = new CertificateRequest(
            "CN=EmberKeeper LAN Session", rsa, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        request.CertificateExtensions.Add(new X509BasicConstraintsExtension(false, false, 0, true));
        request.CertificateExtensions.Add(new X509KeyUsageExtension(
            X509KeyUsageFlags.DigitalSignature | X509KeyUsageFlags.KeyEncipherment, false));
        var usages = new OidCollection();
        usages.Add(new Oid("1.3.6.1.5.5.7.3.1")); // TLS Web Server Authentication
        request.CertificateExtensions.Add(new X509EnhancedKeyUsageExtension(usages, false));

        using var generated = request.CreateSelfSigned(
            DateTimeOffset.UtcNow.AddMinutes(-5), DateTimeOffset.UtcNow.AddHours(12));
        // Windows Schannel cannot use an EphemeralKeySet for server-side TLS.
        // UserKeySet keeps the temporary private key available to Schannel; disposing
        // this certificate at session shutdown releases the imported key container.
        var certificate = new X509Certificate2(
            generated.Export(X509ContentType.Pfx), (string?)null,
            X509KeyStorageFlags.UserKeySet | X509KeyStorageFlags.Exportable);
        if (!certificate.HasPrivateKey)
        {
            certificate.Dispose();
            throw new CryptographicException("Не удалось импортировать закрытый ключ TLS-сертификата.");
        }
        return certificate;
    }

    private static bool IsPrivateIPv4(IPAddress address)
    {
        var bytes = address.GetAddressBytes();
        return bytes.Length == 4 &&
               (bytes[0] == 10 ||
                (bytes[0] == 172 && bytes[1] >= 16 && bytes[1] <= 31) ||
                (bytes[0] == 192 && bytes[1] == 168));
    }

    public Task StartAsync(int port = DefaultPort, CancellationToken cancellationToken = default)
        => StartAsync(IPAddress.Any, port, cancellationToken);

    public Task StartAsync(IPAddress bindAddress, int port = DefaultPort,
        CancellationToken cancellationToken = default)
    {
        if (IsRunning)
            throw new InvalidOperationException("LAN-сессия уже запущена.");
        if (port < 0 || port > 65535)
            throw new ArgumentOutOfRangeException(nameof(port), "Порт должен быть в диапазоне 0–65535.");

        if (bindAddress == null || bindAddress.AddressFamily != AddressFamily.InterNetwork)
            throw new ArgumentException("Хост должен привязываться к IPv4-адресу.", nameof(bindAddress));

        _pairingCode = CreatePairingCode();
        _certificate = CreateSessionCertificate();
        CertificateFingerprint = Convert.ToHexString(SHA256.HashData(_certificate.RawData));
        _shutdown = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        _listener = new TcpListener(bindAddress, port);

        try
        {
            _listener.Start(32);
            Port = ((IPEndPoint)_listener.LocalEndpoint).Port;
            _acceptTask = AcceptLoopAsync(_shutdown.Token);
            return Task.CompletedTask;
        }
        catch
        {
            _listener.Stop();
            _listener = null;
            _shutdown.Dispose();
            _shutdown = null;
            _pairingCode = "";
            _certificate?.Dispose();
            _certificate = null;
            CertificateFingerprint = "";
            throw;
        }
    }

    public async Task StopAsync()
    {
        var listener = _listener;
        var shutdown = _shutdown;
        if (listener == null)
            return;

        _listener = null;
        _shutdown = null;
        try { shutdown?.Cancel(); } catch { }
        try { listener.Stop(); } catch { }

        foreach (var peer in _peers.Values)
            peer.Close();
        _characterAssignments.Clear();
        _playerCharacterSnapshots.Clear();
        _mapBackgroundSent.Clear();
        _resumeCredentials.Clear();
        lock (_resumeSync) _resumeConnecting.Clear();

        if (_acceptTask != null)
        {
            try { await _acceptTask.ConfigureAwait(false); }
            catch (OperationCanceledException) { }
            catch (ObjectDisposedException) { }
            catch (SocketException) { }
        }
        var pending = _connectionTasks.Values.ToArray();
        if (pending.Length > 0)
        {
            try { await Task.WhenAll(pending).ConfigureAwait(false); }
            catch { }
        }
        _resumeCredentials.Clear();
        lock (_resumeSync) _resumeConnecting.Clear();

        _pairingCode = "";
        Port = 0;
        _certificate?.Dispose();
        _certificate = null;
        CertificateFingerprint = "";
        shutdown?.Dispose();
        NotifyPlayersChanged();
    }

    public void SetCharacterEditMode(CharacterEditMode mode)
    {
        if (!Enum.IsDefined(mode))
            throw new ArgumentOutOfRangeException(nameof(mode));

        _editMode = mode;
        Broadcast(new LanWireMessage { Type = "session.edit-mode", EditMode = mode });
    }

    /// <summary>
    /// Назначает лист конкретному подключённому игроку. Клиент не может выбрать
    /// произвольный CharacterId: сервер принимает изменения только назначенного листа.
    /// </summary>
    public void AssignCharacterToPlayer(string playerId, string characterId)
    {
        if (string.IsNullOrWhiteSpace(playerId))
            throw new ArgumentException("Не указан игрок.", nameof(playerId));
        if (string.IsNullOrWhiteSpace(characterId))
            throw new ArgumentException("Не указан персонаж.", nameof(characterId));
        if (!_peers.ContainsKey(playerId))
            throw new InvalidOperationException("Игрок уже отключился.");

        var assignedToAnother = _characterAssignments.Any(pair =>
            pair.Key != playerId &&
            string.Equals(pair.Value, characterId, StringComparison.Ordinal));
        if (assignedToAnother)
            throw new InvalidOperationException("Этот лист уже назначен другому игроку.");

        if (!_characterAssignments.TryGetValue(playerId, out var previous) ||
            !string.Equals(previous, characterId, StringComparison.Ordinal))
        {
            _playerCharacterSnapshots.TryRemove(playerId, out _);
            if (_peers.TryGetValue(playerId, out var assignedPeer))
                _ = assignedPeer.SendAsync(new LanWireMessage { Type = "character.snapshot", Character = null });
        }

        _characterAssignments[playerId] = characterId;
    }

    public string? GetAssignedPlayerId(string characterId)
    {
        if (string.IsNullOrWhiteSpace(characterId)) return null;
        return _characterAssignments.FirstOrDefault(pair =>
            string.Equals(pair.Value, characterId, StringComparison.Ordinal)).Key;
    }

    public string? GetAssignedCharacterId(string playerId)
    {
        if (string.IsNullOrWhiteSpace(playerId)) return null;
        return _characterAssignments.TryGetValue(playerId, out var characterId) ? characterId : null;
    }

    public async Task PublishCharacterSnapshotForCharacterAsync(PlayerVisibleCharacter snapshot)
    {
        if (snapshot == null) throw new ArgumentNullException(nameof(snapshot));
        var playerId = GetAssignedPlayerId(snapshot.Id);
        if (playerId == null)
            throw new InvalidOperationException("Этот лист никому не назначен.");
        await PublishCharacterSnapshotAsync(playerId, snapshot).ConfigureAwait(false);
    }

    /// <summary>
    /// Отправляет и кэширует безопасную копию только назначенному владельцу.
    /// Этот DTO никогда не добавляется в общий снимок игровой сессии.
    /// </summary>
    public Task PublishCharacterSnapshotAsync(string playerId, PlayerVisibleCharacter snapshot)
    {
        if (string.IsNullOrWhiteSpace(playerId))
            throw new ArgumentException("Не указан игрок.", nameof(playerId));
        if (snapshot == null) throw new ArgumentNullException(nameof(snapshot));
        if (!_characterAssignments.TryGetValue(playerId, out var assignedId) ||
            !string.Equals(assignedId, snapshot.Id, StringComparison.Ordinal))
            throw new InvalidOperationException("Этот персонаж не назначен выбранному игроку.");
        if (!_peers.TryGetValue(playerId, out var peer))
            throw new InvalidOperationException("Игрок уже отключился.");

        _playerCharacterSnapshots[playerId] = snapshot;
        return peer.SendAsync(new LanWireMessage
        {
            Type = "character.snapshot",
            Character = snapshot
        });
    }

    public void ClearCharacterAssignment(string playerId)
    {
        if (string.IsNullOrWhiteSpace(playerId)) return;
        _characterAssignments.TryRemove(playerId, out _);
        _playerCharacterSnapshots.TryRemove(playerId, out _);
        if (_peers.TryGetValue(playerId, out var peer))
            _ = peer.SendAsync(new LanWireMessage { Type = "character.snapshot", Character = null });
    }

    /// <summary>
    /// Публикует только безопасную проекцию, подготовленную мастером.
    /// Не передавайте сюда Campaign, HeroStore или внутренние заметки.
    /// </summary>
    public void PublishSnapshot(PlayerSessionSnapshot snapshot)
    {
        if (snapshot == null) throw new ArgumentNullException(nameof(snapshot));
        if (!string.Equals(snapshot.SessionId, _sessionId, StringComparison.Ordinal))
            throw new InvalidOperationException("Снимок относится к другой сессии.");

        var safeSnapshot = snapshot with
        {
            DisplayName = string.IsNullOrWhiteSpace(snapshot.DisplayName) ? _sessionName : snapshot.DisplayName,
            ConnectedPlayers = GetPlayers().Select(p => p.DisplayName).ToArray()
        };

        lock (_snapshotLock)
            _snapshot = safeSnapshot;

        _ = BroadcastSnapshotAsync(safeSnapshot);
    }

    public Task SendPrivateMessageToPlayerAsync(string playerId, string text)
    {
        if (string.IsNullOrWhiteSpace(playerId))
            throw new ArgumentException("Не указан получатель.", nameof(playerId));
        var clean = CleanChatText(text);
        if (clean.Length == 0) return Task.CompletedTask;

        var now = DateTimeOffset.UtcNow;
        var message = new LanWireMessage
        {
            Type = "chat.message",
            Channel = "private",
            SenderName = "Мастер",
            PlayerId = "gm",
            RecipientPlayerId = playerId,
            Text = clean,
            SentAt = now
        };

        if (_peers.TryGetValue(playerId, out var peer))
            return peer.SendAsync(message);
        return Task.CompletedTask;
    }

    public Task BroadcastToPlayersAsync(string text)
    {
        var clean = CleanChatText(text);
        if (clean.Length == 0) return Task.CompletedTask;
        return BroadcastAsync(new LanWireMessage
        {
            Type = "chat.message",
            Channel = "general",
            SenderName = "Мастер",
            PlayerId = "gm",
            Text = clean,
            SentAt = DateTimeOffset.UtcNow
        });
    }

    private async Task AcceptLoopAsync(CancellationToken cancellationToken)
    {
        var listener = _listener;
        if (listener == null) return;

        while (!cancellationToken.IsCancellationRequested)
        {
            TcpClient client;
            try
            {
                client = await listener.AcceptTcpClientAsync(cancellationToken).ConfigureAwait(false);
            }
            catch (OperationCanceledException) { break; }
            catch (ObjectDisposedException) { break; }
            catch (SocketException) when (cancellationToken.IsCancellationRequested) { break; }

            client.NoDelay = true;
            if (!_connectionGate.Wait(0))
            {
                client.Close();
                continue;
            }
            var connectionId = Guid.NewGuid().ToString("N");
            var task = HandlePeerAsync(client, cancellationToken);
            _connectionTasks[connectionId] = task;
            _ = task.ContinueWith(_ => _connectionTasks.TryRemove(connectionId, out var ignored),
                CancellationToken.None, TaskContinuationOptions.ExecuteSynchronously, TaskScheduler.Default);
        }
    }

    private async Task HandlePeerAsync(TcpClient client, CancellationToken serverToken)
    {
        string? playerId = null;
        Peer? peer = null;
        bool slotReserved = false;
        bool registered = false;
        bool resumeClaimed = false;
        try
        {
            using (client)
            using (var linked = CancellationTokenSource.CreateLinkedTokenSource(serverToken))
            {
                linked.CancelAfter(TimeSpan.FromSeconds(10));
                using var tlsStream = new SslStream(client.GetStream(), leaveInnerStreamOpen: false);
                await tlsStream.AuthenticateAsServerAsync(new SslServerAuthenticationOptions
                {
                    ServerCertificate = _certificate ?? throw new InvalidOperationException("TLS-сертификат хоста не создан."),
                    EnabledSslProtocols = SslProtocols.Tls12 | SslProtocols.Tls13,
                    CertificateRevocationCheckMode = X509RevocationMode.NoCheck
                }, linked.Token).ConfigureAwait(false);
                Stream stream = tlsStream;
                var hello = await LanProtocol.ReadAsync(stream, linked.Token).ConfigureAwait(false);
                if (hello == null || !string.Equals(hello.Type, "hello", StringComparison.Ordinal))
                {
                    await TrySendErrorAsync(stream, "Первым сообщением должен быть hello.", linked.Token).ConfigureAwait(false);
                    return;
                }

                if (!IsValidPairingCode(hello.JoinCode))
                {
                    await TrySendErrorAsync(stream, "Неверный код подключения.", linked.Token).ConfigureAwait(false);
                    return;
                }

                string? resumeToken = null;
                if (hello.PlayerId != null || hello.ResumeToken != null)
                {
                    var resumeError = "";
                    lock (_resumeSync)
                    {
                        PurgeExpiredResumeEntriesLocked();
                        if (string.IsNullOrWhiteSpace(hello.PlayerId) ||
                            hello.PlayerId.Length != 32 || hello.PlayerId.Any(c => !Uri.IsHexDigit(c)) ||
                            !_resumeCredentials.TryGetValue(hello.PlayerId, out var credential))
                        {
                            resumeError = "Срок повторного подключения истёк или хост был перезапущен. Подключись ещё раз как новый участник.";
                        }
                        else if (!IsValidResumeToken(hello.ResumeToken, credential.TokenHash))
                        {
                            resumeError = "Ключ повторного подключения недействителен.";
                        }
                        else if (_peers.ContainsKey(hello.PlayerId) || !_resumeConnecting.Add(hello.PlayerId))
                        {
                            resumeError = "Этот участник уже подключён. Закрой предыдущее подключение и повтори попытку.";
                        }
                        else
                        {
                            playerId = hello.PlayerId;
                            resumeToken = hello.ResumeToken!.Trim().ToUpperInvariant();
                            resumeClaimed = true;
                        }
                    }

                    if (resumeError.Length > 0)
                    {
                        await TrySendErrorAsync(stream, resumeError, linked.Token).ConfigureAwait(false);
                        return;
                    }
                }
                else
                {
                    bool resumeCapacityAvailable;
                    lock (_resumeSync)
                        resumeCapacityAvailable = EnsureResumeCapacityLocked();
                    if (!resumeCapacityAvailable)
                    {
                        await TrySendErrorAsync(stream,
                            "Слишком много недавно отключившихся участников. Попробуй подключиться позже.",
                            linked.Token).ConfigureAwait(false);
                        return;
                    }
                }

                if (!_playerSlots.Wait(0))
                {
                    await TrySendErrorAsync(stream, "В сессии уже максимальное число игроков (12).", linked.Token).ConfigureAwait(false);
                    return;
                }
                slotReserved = true;

                var displayName = CleanDisplayName(hello.DisplayName);
                if (playerId == null)
                {
                    playerId = Guid.NewGuid().ToString("N");
                    resumeToken = CreateResumeToken();
                }
                peer = new Peer(playerId, displayName, client, stream);
                if (!_peers.TryAdd(playerId, peer))
                    return;
                registered = true;
                lock (_resumeSync)
                {
                    _resumeConnecting.Remove(playerId);
                    _resumeCredentials[playerId] = new ResumeCredential(
                        HashResumeToken(resumeToken!), DateTimeOffset.MaxValue);
                }
                linked.CancelAfter(Timeout.InfiniteTimeSpan);

                PlayerSessionSnapshot? currentSnapshot;
                lock (_snapshotLock) currentSnapshot = _snapshot;

                await peer.SendAsync(new LanWireMessage
                {
                    Type = "welcome",
                    SessionId = _sessionId,
                    PlayerId = playerId,
                    DisplayName = displayName,
                    PrivacyNotice = "Важно: мастер может просматривать все сообщения, включая личные переписки между игроками.",
                    EditMode = _editMode,
                    Snapshot = currentSnapshot,
                    Character = _playerCharacterSnapshots.TryGetValue(playerId, out var assignedCharacter)
                        ? assignedCharacter : null,
                    ResumeToken = resumeToken,
                    Players = GetPlayers()
                }, linked.Token).ConfigureAwait(false);
                if (!string.IsNullOrWhiteSpace(currentSnapshot?.Map?.BackgroundImageId) &&
                    !string.IsNullOrWhiteSpace(currentSnapshot.Map.BackgroundImageBase64))
                    _mapBackgroundSent[playerId] = currentSnapshot.Map.BackgroundImageId;

                NotifyPlayersChanged();

                while (!linked.IsCancellationRequested && client.Connected)
                {
                    linked.CancelAfter(TimeSpan.FromSeconds(PeerIdleTimeoutSeconds));
                    var message = await LanProtocol.ReadAsync(stream, linked.Token).ConfigureAwait(false);
                    if (message == null) break;
                    await HandleClientMessageAsync(peer, message, linked.Token).ConfigureAwait(false);
                }
            }
        }
        catch (OperationCanceledException) { }
        catch (AuthenticationException ex)
        {
            Console.Error.WriteLine("LAN host TLS authentication failed: " + ex);
        }
        catch (IOException ex)
        {
            Console.Error.WriteLine("LAN host transport closed: " + ex.Message);
        }
        catch (SocketException ex)
        {
            Console.Error.WriteLine("LAN host socket failed: " + ex.Message);
        }
        catch (ObjectDisposedException) { }
        catch (JsonException ex)
        {
            Console.Error.WriteLine("LAN host received invalid JSON: " + ex.Message);
        }
        finally
        {
            if (registered && playerId != null)
            {
                lock (_resumeSync)
                {
                    _peers.TryRemove(playerId, out _);
                    _resumeConnecting.Remove(playerId);
                    if (_resumeCredentials.TryGetValue(playerId, out var credential))
                        _resumeCredentials[playerId] = credential with
                        {
                            ExpiresAt = DateTimeOffset.UtcNow.AddMinutes(ResumeWindowMinutes)
                        };
                }
                // Keep the character assignment and its last private snapshot for a short reconnect window.
                _mapBackgroundSent.TryRemove(playerId, out _);
                peer?.Dispose();
                _playerSlots.Release();
                NotifyPlayersChanged();
            }
            else
            {
                if (resumeClaimed && playerId != null)
                {
                    lock (_resumeSync) _resumeConnecting.Remove(playerId);
                }
                if (slotReserved)
                    _playerSlots.Release();
            }
            _connectionGate.Release();
        }
    }

    private async Task HandleClientMessageAsync(Peer peer, LanWireMessage message, CancellationToken cancellationToken)
    {
        switch (message.Type)
        {
            case "chat.send":
            {
                var clean = CleanChatText(message.Text);
                if (clean.Length == 0) return;
                var channel = string.Equals(message.Channel, "private", StringComparison.OrdinalIgnoreCase)
                    ? "private" : "general";
                var recipient = message.RecipientPlayerId;
                if (channel == "private" && string.IsNullOrWhiteSpace(recipient))
                {
                    await peer.SendAsync(new LanWireMessage { Type = "error", Error = "Для личного сообщения нужен получатель." }, cancellationToken).ConfigureAwait(false);
                    return;
                }

                if (channel == "private" && recipient != "gm" && !_peers.ContainsKey(recipient!))
                {
                    await peer.SendAsync(new LanWireMessage { Type = "error", Error = "Получатель больше не подключён." }, cancellationToken).ConfigureAwait(false);
                    return;
                }

                var sentAt = DateTimeOffset.UtcNow;
                var chat = new SessionChatReceived(peer.Id, peer.DisplayName, channel, recipient, clean, sentAt);
                RaiseSafely(ChatReceived, chat);

                var wire = new LanWireMessage
                {
                    Type = "chat.message",
                    Channel = channel,
                    PlayerId = peer.Id,
                    SenderName = peer.DisplayName,
                    RecipientPlayerId = recipient,
                    Text = clean,
                    SentAt = sentAt
                };

                if (channel == "general")
                    await BroadcastAsync(wire, cancellationToken).ConfigureAwait(false);
                else
                {
                    if (recipient == "gm")
                        await peer.SendAsync(new LanWireMessage { Type = "chat.sent", SentAt = sentAt }, cancellationToken).ConfigureAwait(false);
                    else if (_peers.TryGetValue(recipient!, out var target))
                    {
                        await target.SendAsync(wire, cancellationToken).ConfigureAwait(false);
                        await peer.SendAsync(new LanWireMessage { Type = "chat.message", Channel = "private",
                            PlayerId = peer.Id, SenderName = peer.DisplayName, RecipientPlayerId = recipient,
                            Text = clean, SentAt = sentAt }, cancellationToken).ConfigureAwait(false);
                    }
                }
                break;
            }
            case "character.update":
            {
                if (string.IsNullOrWhiteSpace(message.CharacterId) ||
                    string.IsNullOrWhiteSpace(message.Field) ||
                    string.IsNullOrWhiteSpace(message.ValueJson) ||
                    message.ValueJson.Length > 24000 ||
                    !Enum.TryParse(message.Field, true, out CharacterField field) ||
                    !Enum.IsDefined(field))
                {
                    await peer.SendAsync(new LanWireMessage { Type = "error", Error = "Некорректное изменение листа." }, cancellationToken).ConfigureAwait(false);
                    return;
                }

                if (!_characterAssignments.TryGetValue(peer.Id, out var assignedCharacterId) ||
                    !string.Equals(assignedCharacterId, message.CharacterId, StringComparison.Ordinal))
                {
                    await peer.SendAsync(new LanWireMessage
                    {
                        Type = "error",
                        Error = "Мастер ещё не назначил тебе этот лист персонажа."
                    }, cancellationToken).ConfigureAwait(false);
                    return;
                }

                if (!SessionAccessPolicy.CanEditCharacter(SessionRole.Player, _editMode, field))
                {
                    await peer.SendAsync(new LanWireMessage { Type = "error", Error = "Мастер запретил изменение этого поля листа." }, cancellationToken).ConfigureAwait(false);
                    return;
                }

                var updateRequest = new SessionCharacterUpdateRequested(
                    peer.Id, peer.DisplayName, field, message.CharacterId, message.ValueJson);
                var handler = CharacterUpdateHandler;
                if (handler == null)
                {
                    await peer.SendAsync(new LanWireMessage
                    {
                        Type = "error",
                        Error = "Синхронизация листов пока не подключена в приложении мастера."
                    }, cancellationToken).ConfigureAwait(false);
                    return;
                }

                bool applied;
                try { applied = await handler(updateRequest).ConfigureAwait(false); }
                catch { applied = false; }

                if (!applied)
                {
                    await peer.SendAsync(new LanWireMessage
                    {
                        Type = "error",
                        Error = "Мастер не подтвердил это изменение листа."
                    }, cancellationToken).ConfigureAwait(false);
                    return;
                }

                RaiseSafely(CharacterUpdateRequested, updateRequest);
                await peer.SendAsync(new LanWireMessage
                {
                    Type = "character.update-accepted",
                    CharacterId = message.CharacterId,
                    Field = field.ToString()
                }, cancellationToken).ConfigureAwait(false);
                break;
            }
            case "ping":
                await peer.SendAsync(new LanWireMessage { Type = "pong", SentAt = DateTimeOffset.UtcNow }, cancellationToken).ConfigureAwait(false);
                break;
            default:
                await peer.SendAsync(new LanWireMessage { Type = "error", Error = "Неизвестный тип сообщения." }, cancellationToken).ConfigureAwait(false);
                break;
        }
    }

    private bool EnsureResumeCapacityLocked()
    {
        PurgeExpiredResumeEntriesLocked();
        if (_resumeCredentials.Count < MaxResumeCredentials)
            return true;

        // Evict the soonest-expiring offline entry. Active and in-progress reconnects are never evicted.
        var candidate = _resumeCredentials
            .Where(pair => !_peers.ContainsKey(pair.Key) && !_resumeConnecting.Contains(pair.Key))
            .OrderBy(pair => pair.Value.ExpiresAt)
            .FirstOrDefault();

        if (candidate.Key == null || !_resumeCredentials.TryRemove(candidate.Key, out _))
            return false;

        _characterAssignments.TryRemove(candidate.Key, out _);
        _playerCharacterSnapshots.TryRemove(candidate.Key, out _);
        _mapBackgroundSent.TryRemove(candidate.Key, out _);
        return _resumeCredentials.Count < MaxResumeCredentials;
    }

    private void PurgeExpiredResumeEntriesLocked()
    {
        var now = DateTimeOffset.UtcNow;
        foreach (var pair in _resumeCredentials)
        {
            if (pair.Value.ExpiresAt > now || _peers.ContainsKey(pair.Key) || _resumeConnecting.Contains(pair.Key))
                continue;

            if (_resumeCredentials.TryRemove(pair.Key, out _))
            {
                _characterAssignments.TryRemove(pair.Key, out _);
                _playerCharacterSnapshots.TryRemove(pair.Key, out _);
                _mapBackgroundSent.TryRemove(pair.Key, out _);
            }
        }
    }

    private static string CreateResumeToken()
        => Convert.ToHexString(RandomNumberGenerator.GetBytes(32));

    private static byte[] HashResumeToken(string token)
        => SHA256.HashData(Encoding.UTF8.GetBytes(token));

    private static bool IsValidResumeToken(string? provided, byte[] expectedHash)
    {
        if (string.IsNullOrWhiteSpace(provided))
            return false;
        var token = provided.Trim().ToUpperInvariant();
        if (token.Length != 64 || token.Any(c => !Uri.IsHexDigit(c)))
            return false;
        var actualHash = HashResumeToken(token);
        return CryptographicOperations.FixedTimeEquals(actualHash, expectedHash);
    }

    private bool IsValidPairingCode(string? provided)
    {
        if (string.IsNullOrEmpty(provided) || string.IsNullOrEmpty(_pairingCode))
            return false;
        var expected = Encoding.UTF8.GetBytes(_pairingCode);
        var actual = Encoding.UTF8.GetBytes(provided.Trim().ToUpperInvariant());
        return CryptographicOperations.FixedTimeEquals(expected, actual);
    }

    private static string CreatePairingCode()
    {
        var bytes = RandomNumberGenerator.GetBytes(6);
        return Convert.ToHexString(bytes);
    }

    private static string CleanDisplayName(string? name)
    {
        var clean = (name ?? "").Trim();
        if (clean.Length == 0) clean = "Игрок";
        clean = new string(clean.Where(c => !char.IsControl(c)).Take(32).ToArray());
        return clean.Length == 0 ? "Игрок" : clean;
    }

    private static string CleanChatText(string? text)
    {
        if (string.IsNullOrWhiteSpace(text)) return "";
        var clean = new string(text.Where(c => c == '\n' || c == '\t' || !char.IsControl(c)).Take(MaxChatLength).ToArray()).Trim();
        return clean;
    }

    private IReadOnlyList<ConnectedPlayerInfo> GetPlayers()
        => _peers.Values
            .Select(p => new ConnectedPlayerInfo(p.Id, p.DisplayName, p.JoinedAt))
            .OrderBy(p => p.DisplayName, StringComparer.CurrentCultureIgnoreCase)
            .ToArray();

    private void NotifyPlayersChanged()
    {
        var players = GetPlayers();
        RaiseSafely(PlayersChanged, players);
        Broadcast(new LanWireMessage { Type = "session.players", Players = players });
    }

    private void Broadcast(LanWireMessage message)
        => _ = BroadcastAsync(message);

    private async Task BroadcastSnapshotAsync(PlayerSessionSnapshot snapshot)
    {
        var imageId = snapshot.Map?.BackgroundImageId;
        var peers = _peers.Values.ToArray();
        foreach (var peer in peers)
        {
            var peerSnapshot = snapshot;
            if (string.IsNullOrWhiteSpace(imageId))
            {
                _mapBackgroundSent.TryRemove(peer.Id, out _);
            }
            else if (_mapBackgroundSent.TryGetValue(peer.Id, out var sentId) &&
                     string.Equals(sentId, imageId, StringComparison.Ordinal))
            {
                // The player already has this asset. Keep the lightweight live map update.
                peerSnapshot = snapshot with
                {
                    Map = snapshot.Map! with { BackgroundImageBase64 = null }
                };
            }

            try
            {
                await peer.SendAsync(new LanWireMessage
                {
                    Type = "session.snapshot",
                    Snapshot = peerSnapshot
                }).ConfigureAwait(false);
                if (!string.IsNullOrWhiteSpace(imageId) &&
                    !string.IsNullOrWhiteSpace(snapshot.Map?.BackgroundImageBase64))
                    _mapBackgroundSent[peer.Id] = imageId;
            }
            catch (IOException) { }
            catch (ObjectDisposedException) { }
        }
    }

    private async Task BroadcastAsync(LanWireMessage message, CancellationToken cancellationToken = default)
    {
        var peers = _peers.Values.ToArray();
        foreach (var peer in peers)
        {
            try { await peer.SendAsync(message, cancellationToken).ConfigureAwait(false); }
            catch (IOException) { }
            catch (ObjectDisposedException) { }
            catch (OperationCanceledException) { }
        }
    }

    private static async Task TrySendErrorAsync(Stream stream, string error, CancellationToken cancellationToken)
    {
        try { await LanProtocol.WriteAsync(stream, new LanWireMessage { Type = "error", Error = error }, cancellationToken).ConfigureAwait(false); }
        catch { }
    }

    private static void RaiseSafely<T>(Action<T>? handler, T args)
    {
        try { handler?.Invoke(args); } catch { }
    }

    public async ValueTask DisposeAsync() => await StopAsync().ConfigureAwait(false);

    private sealed class Peer : IDisposable
    {
        private readonly SemaphoreSlim _sendLock = new(1, 1);
        public Peer(string id, string displayName, TcpClient client, Stream stream)
        {
            Id = id;
            DisplayName = displayName;
            Client = client;
            Stream = stream;
            JoinedAt = DateTimeOffset.UtcNow;
        }
        public string Id { get; }
        public string DisplayName { get; }
        public DateTimeOffset JoinedAt { get; }
        public TcpClient Client { get; }
        public Stream Stream { get; }

        public async Task SendAsync(LanWireMessage message, CancellationToken cancellationToken = default)
        {
            await _sendLock.WaitAsync(cancellationToken).ConfigureAwait(false);
            try { await LanProtocol.WriteAsync(Stream, message, cancellationToken, LanSessionHost.MaxServerMessageBytes).ConfigureAwait(false); }
            finally { _sendLock.Release(); }
        }

        public void Close()
        {
            try { Client.Close(); } catch { }
        }

        public void Dispose() => Close();
    }
}

/// <summary>Клиентский транспорт для отдельного приложения игрока (desktop/mobile).</summary>
public sealed class LanSessionClient : IAsyncDisposable
{
    private readonly SemaphoreSlim _sendLock = new(1, 1);
    private TcpClient? _client;
    private Stream? _stream;
    private CancellationTokenSource? _receiveCancellation;
    private Task? _receiveTask;
    private Task? _heartbeatTask;
    private int _connectionState;
    private long _lastPongUtcTicks;
    private const int HeartbeatIntervalSeconds = 20;
    private const int HeartbeatTimeoutSeconds = 70;

    public event Action<LanWireMessage>? MessageReceived;
    public event Action<string>? Disconnected;

    public string? SessionId { get; private set; }
    public string? PlayerId { get; private set; }
    public string? DisplayName { get; private set; }
    public string? ResumeToken { get; private set; }
    public DateTimeOffset LastPongAtUtc => new(Interlocked.Read(ref _lastPongUtcTicks), TimeSpan.Zero);
    public bool IsConnected => Volatile.Read(ref _connectionState) == 1;

    public static string NormalizeCertificateFingerprint(string fingerprint)
    {
        var compact = new string((fingerprint ?? "")
            .Where(c => !char.IsWhiteSpace(c) && c != ':' && c != '-')
            .ToArray());
        if (compact.Length != 64 || compact.Any(c => !Uri.IsHexDigit(c)))
            throw new ArgumentException("SHA-256 отпечаток должен содержать ровно 64 шестнадцатеричных символа.", nameof(fingerprint));
        return compact.ToUpperInvariant();
    }

    public async Task<LanWireMessage> ConnectAsync(
        string host,
        int port,
        string pairingCode,
        string displayName,
        string expectedCertificateFingerprint,
        string? resumePlayerId = null,
        string? resumeToken = null,
        CancellationToken cancellationToken = default)
    {
        if (_client != null) throw new InvalidOperationException("Клиент уже подключён.");
        if (string.IsNullOrWhiteSpace(host)) throw new ArgumentException("Укажи IP-адрес компьютера мастера.", nameof(host));
        if (port < 1024 || port > 65535) throw new ArgumentOutOfRangeException(nameof(port));
        if (string.IsNullOrWhiteSpace(pairingCode)) throw new ArgumentException("Нужен код подключения.", nameof(pairingCode));

        var expectedFingerprint = Convert.FromHexString(NormalizeCertificateFingerprint(expectedCertificateFingerprint));
        var client = new TcpClient { NoDelay = true };
        SslStream? tlsStream = null;
        try
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            timeout.CancelAfter(TimeSpan.FromSeconds(10));
            await client.ConnectAsync(host.Trim(), port, timeout.Token).ConfigureAwait(false);
            var certificatePinRejected = false;
            tlsStream = new SslStream(client.GetStream(), leaveInnerStreamOpen: false,
                (_, certificate, _, _) =>
                {
                    if (certificate == null)
                    {
                        certificatePinRejected = true;
                        return false;
                    }
                    var actualFingerprint = SHA256.HashData(certificate.GetRawCertData());
                    var matches = CryptographicOperations.FixedTimeEquals(actualFingerprint, expectedFingerprint);
                    certificatePinRejected = !matches;
                    return matches;
                });

            try
            {
                await tlsStream.AuthenticateAsClientAsync(new SslClientAuthenticationOptions
                {
                    TargetHost = host.Trim(),
                    EnabledSslProtocols = SslProtocols.Tls12 | SslProtocols.Tls13,
                    CertificateRevocationCheckMode = X509RevocationMode.NoCheck
                }, timeout.Token).ConfigureAwait(false);
            }
            catch (Exception ex) when (certificatePinRejected &&
                (ex is AuthenticationException || ex is IOException))
            {
                throw new AuthenticationException(
                    "Отпечаток сертификата мастера не совпадает. Сверь SHA-256 отпечаток с мастером.", ex);
            }

            // Код приглашения передаётся только после успешной проверки TLS-сертификата.
            await LanProtocol.WriteAsync(tlsStream, new LanWireMessage
            {
                Type = "hello",
                JoinCode = pairingCode.Trim().ToUpperInvariant(),
                DisplayName = displayName,
                PlayerId = resumePlayerId,
                ResumeToken = resumeToken
            }, timeout.Token).ConfigureAwait(false);

            var response = await LanProtocol.ReadAsync(
                tlsStream, timeout.Token, LanSessionHost.MaxServerMessageBytes).ConfigureAwait(false);
            if (response == null)
                throw new IOException("Сервер закрыл подключение до ответа.");
            if (response.Type == "error")
            {
                try { await tlsStream.ShutdownAsync().ConfigureAwait(false); } catch { }
                throw new InvalidOperationException(response.Error ?? "Не удалось подключиться к сессии.");
            }
            if (response.Type != "welcome" || string.IsNullOrWhiteSpace(response.PlayerId))
                throw new IOException("Сервер прислал некорректный ответ.");

            if (string.IsNullOrWhiteSpace(response.ResumeToken))
                throw new InvalidDataException("Сервер не выдал ключ повторного подключения.");

            _client = client;
            _stream = tlsStream;
            tlsStream = null; // ownership moves to the client instance
            SessionId = response.SessionId;
            PlayerId = response.PlayerId;
            DisplayName = response.DisplayName;
            ResumeToken = response.ResumeToken;
            Interlocked.Exchange(ref _connectionState, 1);
            Interlocked.Exchange(ref _lastPongUtcTicks, DateTime.UtcNow.Ticks);
            _receiveCancellation = new CancellationTokenSource();
            _receiveTask = ReceiveLoopAsync(_receiveCancellation.Token);
            _heartbeatTask = HeartbeatLoopAsync(_receiveCancellation.Token);
            return response;
        }
        catch (AuthenticationException ex)
        {
            throw new AuthenticationException(
                "Не совпал SHA-256 отпечаток сертификата мастера. Проверь его у мастера и повтори подключение.", ex);
        }
        finally
        {
            if (tlsStream != null)
                await tlsStream.DisposeAsync().ConfigureAwait(false);
            if (_client == null)
                client.Dispose();
        }
    }

    public Task SendChatAsync(string text, string channel = "general", string? recipientPlayerId = null,
        CancellationToken cancellationToken = default)
    {
        if (channel != "general" && channel != "private")
            throw new ArgumentException("Канал должен быть general или private.", nameof(channel));
        return SendAsync(new LanWireMessage
        {
            Type = "chat.send",
            Text = text,
            Channel = channel,
            RecipientPlayerId = recipientPlayerId
        }, cancellationToken);
    }

    public Task SendCharacterUpdateAsync(string characterId, CharacterField field, string valueJson,
        CancellationToken cancellationToken = default)
    {
        return SendAsync(new LanWireMessage
        {
            Type = "character.update",
            CharacterId = characterId,
            Field = field.ToString(),
            ValueJson = valueJson
        }, cancellationToken);
    }

    public Task PingAsync(CancellationToken cancellationToken = default)
        => SendAsync(new LanWireMessage { Type = "ping" }, cancellationToken);

    public async Task DisconnectAsync()
    {
        var cancel = _receiveCancellation;
        var stream = _stream;
        var client = _client;
        var receiveTask = _receiveTask;
        var heartbeatTask = _heartbeatTask;
        _receiveCancellation = null;
        _stream = null;
        _client = null;
        _receiveTask = null;
        _heartbeatTask = null;
        Interlocked.Exchange(ref _connectionState, 0);
        try { cancel?.Cancel(); } catch { }
        try { client?.Close(); } catch { }
        if (receiveTask != null)
        {
            try { await receiveTask.ConfigureAwait(false); } catch { }
        }
        if (heartbeatTask != null)
        {
            try { await heartbeatTask.ConfigureAwait(false); } catch { }
        }
        try { (stream as IDisposable)?.Dispose(); } catch { }
        cancel?.Dispose();
    }

    private async Task SendAsync(LanWireMessage message, CancellationToken cancellationToken)
    {
        var stream = _stream;
        if (stream == null || !IsConnected)
            throw new InvalidOperationException("Клиент не подключён.");

        await _sendLock.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            await LanProtocol.WriteAsync(stream, message, cancellationToken).ConfigureAwait(false);
        }
        catch
        {
            try { _client?.Close(); } catch { }
            throw;
        }
        finally { _sendLock.Release(); }
    }

    private async Task ReceiveLoopAsync(CancellationToken cancellationToken)
    {
        string reason = "Соединение с мастером закрыто.";
        try
        {
            var stream = _stream;
            if (stream == null) return;
            while (!cancellationToken.IsCancellationRequested)
            {
                var message = await LanProtocol.ReadAsync(stream, cancellationToken, LanSessionHost.MaxServerMessageBytes).ConfigureAwait(false);
                if (message == null) break;
                if (string.Equals(message.Type, "pong", StringComparison.Ordinal))
                {
                    Interlocked.Exchange(ref _lastPongUtcTicks, DateTime.UtcNow.Ticks);
                    continue;
                }
                try { MessageReceived?.Invoke(message); } catch { }
            }
        }
        catch (OperationCanceledException) { reason = "Подключение закрыто."; }
        catch (IOException) { reason = "Соединение с мастером прервано."; }
        catch (SocketException) { reason = "Сетевая связь с мастером потеряна."; }
        finally
        {
            Interlocked.Exchange(ref _connectionState, 0);
            try { Disconnected?.Invoke(reason); } catch { }
        }
    }

    private async Task HeartbeatLoopAsync(CancellationToken cancellationToken)
    {
        try
        {
            while (!cancellationToken.IsCancellationRequested)
            {
                await Task.Delay(TimeSpan.FromSeconds(HeartbeatIntervalSeconds), cancellationToken)
                    .ConfigureAwait(false);

                var lastPongTicks = Interlocked.Read(ref _lastPongUtcTicks);
                if (lastPongTicks == 0 ||
                    DateTime.UtcNow.Ticks - lastPongTicks > TimeSpan.FromSeconds(HeartbeatTimeoutSeconds).Ticks)
                {
                    try { _client?.Close(); } catch { }
                    return;
                }

                await PingAsync(cancellationToken).ConfigureAwait(false);
            }
        }
        catch (OperationCanceledException) { }
        catch
        {
            try { _client?.Close(); } catch { }
        }
    }

    public async ValueTask DisposeAsync()
    {
        await DisconnectAsync().ConfigureAwait(false);
        _sendLock.Dispose();
    }
}

internal static class LanProtocol
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true,
        MaxDepth = 32
    };

    public static async Task WriteAsync(Stream stream, LanWireMessage message, CancellationToken cancellationToken,
        int maxBytes = LanSessionHost.MaxMessageBytes)
    {
        var payload = JsonSerializer.SerializeToUtf8Bytes(message, JsonOptions);
        if (payload.Length > maxBytes)
            throw new InvalidDataException("Сетевое сообщение превышает допустимый размер.");

        var frame = new byte[payload.Length + 1];
        Buffer.BlockCopy(payload, 0, frame, 0, payload.Length);
        frame[frame.Length - 1] = (byte)'\n';
        await stream.WriteAsync(frame.AsMemory(0, frame.Length), cancellationToken).ConfigureAwait(false);
        await stream.FlushAsync(cancellationToken).ConfigureAwait(false);
    }

    public static async Task<LanWireMessage?> ReadAsync(Stream stream, CancellationToken cancellationToken,
        int maxBytes = LanSessionHost.MaxMessageBytes)
    {
        var buffer = new ArrayBufferWriter<byte>();
        var one = new byte[1];
        while (true)
        {
            var read = await stream.ReadAsync(one.AsMemory(0, 1), cancellationToken).ConfigureAwait(false);
            if (read == 0)
            {
                if (buffer.WrittenCount == 0) return null;
                throw new EndOfStreamException("Соединение оборвалось внутри сообщения.");
            }
            if (one[0] == (byte)'\n') break;
            if (buffer.WrittenCount >= maxBytes)
                throw new InvalidDataException("Сетевое сообщение слишком большое.");
            buffer.GetSpan(1)[0] = one[0];
            buffer.Advance(1);
        }

        if (buffer.WrittenCount == 0) return null;
        return JsonSerializer.Deserialize<LanWireMessage>(buffer.WrittenSpan, JsonOptions);
    }
}
