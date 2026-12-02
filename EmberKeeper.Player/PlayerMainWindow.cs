using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Input;
using Avalonia.Layout;
using Avalonia.Media;
using Avalonia.Threading;
using EmberKeeper.Networking;

namespace EmberKeeper.Player;

public sealed class PlayerMainWindow : Window
{
    private readonly TextBox _hostInput;
    private readonly TextBox _portInput;
    private readonly TextBox _codeInput;
    private readonly TextBox _fingerprintInput;
    private readonly TextBox _nameInput;
    private readonly CheckBox _privacyConsent;
    private readonly TextBlock _connectStatus;
    private readonly StackPanel _connectPanel;
    private readonly StackPanel _sessionPanel;
    private readonly TextBlock _sessionTitle;
    private readonly TextBlock _shareInfo;
    private readonly PlayerMapPreview _mapPreview;
    private readonly TextBlock _roster;
    private readonly TextBlock _editPermission;
    private readonly StackPanel _messages;
    private readonly ComboBox _chatTarget;
    private readonly TextBox _messageInput;
    private readonly Button _sendButton;
    private readonly Grid _sessionBody;
    private readonly Grid _compose;
    private readonly StackPanel _side;
    private readonly TextBlock _characterSummary;
    private readonly TextBox _characterName;
    private readonly TextBox _characterAppearance;
    private readonly TextBox _characterBackstory;
    private readonly TextBox _characterLevel;
    private readonly TextBox _characterArmorClass;
    private readonly TextBox _characterHitPoints;
    private readonly TextBox _characterSpeed;
    private readonly TextBox _characterInitiative;
    private readonly TextBox _characterDarkvision;
    private readonly TextBox _characterPassivePerception;
    private readonly TextBox _characterHitDice;
    private readonly TextBox _characterSpellcasting;
    private readonly TextBox _characterAbilities;
    private readonly TextBox _characterSaves;
    private readonly TextBox _characterSkills;
    private readonly TextBox _characterEquipment;
    private readonly TextBox _characterCurrency;
    private readonly TextBox _characterAttacks;
    private readonly TextBox _characterSpells;
    private readonly TextBox _characterFeatures;
    private readonly TextBox _characterFeats;
    private readonly TextBox _characterTraits;
    private readonly TextBox _characterNotes;
    private readonly TextBlock _characterStatus;
    private readonly Button _saveCharacterButton;
    private string? _characterId;
    private CharacterEditMode? _currentEditMode;
    private bool _savingCharacter;
    private PlayerVisibleCharacter? _pendingCharacterSnapshot;
    private bool _compactLayout;
    private readonly List<ConnectedPlayerInfo> _players = new();
    private LanSessionClient? _client;
    private Action<string>? _disconnectedHandler;
    private string? _resumePlayerId;
    private string? _resumeToken;
    private int _messageCount;

    public PlayerMainWindow()
    {
        Title = "EmberKeeper Player";
        Width = 980;
        Height = 760;
        MinWidth = 360;
        MinHeight = 560;
        WindowStartupLocation = WindowStartupLocation.CenterScreen;
        Background = Brush("#101820");

        var root = new Grid
        {
            RowDefinitions = new RowDefinitions("Auto,*"),
            Margin = new Thickness(22)
        };

        var header = new StackPanel { Spacing = 4, Margin = new Thickness(0, 0, 0, 18) };
        header.Children.Add(new TextBlock
        {
            Text = "EMBERKEEPER",
            FontSize = 11,
            FontWeight = FontWeight.Bold,
            LetterSpacing = 2,
            Foreground = Brush("#70cbb6")
        });
        header.Children.Add(new TextBlock
        {
            Text = "Player",
            FontSize = 28,
            FontWeight = FontWeight.Bold,
            Foreground = Brush("#eef4f7")
        });
        header.Children.Add(new TextBlock
        {
            Text = "Подключение к игровой сессии мастера",
            FontSize = 13,
            Foreground = Brush("#9baab3")
        });
        root.Children.Add(header);

        var content = new Grid();
        Grid.SetRow(content, 1);
        root.Children.Add(content);
        var contentStack = new StackPanel { Spacing = 14 };

        _connectPanel = new StackPanel
        {
            Spacing = 12,
            MaxWidth = 540,
            HorizontalAlignment = HorizontalAlignment.Center,
            VerticalAlignment = VerticalAlignment.Center
        };

        _connectPanel.Children.Add(Section("ПОДКЛЮЧЕНИЕ"));
        _hostInput = Field("IP-адрес компьютера мастера", "Например, 192.168.1.20");
        _portInput = Field("Порт", LanSessionHost.DefaultPort.ToString());
        _codeInput = Field("Код приглашения", "12-значный код из EmberKeeper DM");
        _fingerprintInput = Field("SHA-256 отпечаток сертификата мастера", "64 шестнадцатеричных символа");
        _nameInput = Field("Твоё имя в игре", "Игрок");
        _connectPanel.Children.Add(_hostInput);
        _connectPanel.Children.Add(_portInput);
        _connectPanel.Children.Add(_codeInput);
        _connectPanel.Children.Add(_fingerprintInput);
        _connectPanel.Children.Add(new TextBlock
        {
            Text = "Сверь отпечаток с тем, что показано у мастера. Не используй отпечаток, полученный только от неизвестного адресата.",
            Foreground = Brush("#a5b4bc"),
            FontSize = 11,
            TextWrapping = TextWrapping.Wrap
        });
        _connectPanel.Children.Add(_nameInput);

        _privacyConsent = new CheckBox
        {
            Content = "Я понимаю, что мастер может читать общий чат и все личные переписки.",
            IsChecked = false,
            Foreground = Brush("#e5edf1"),
            FontSize = 12,
            MaxWidth = 520
        };
        _connectPanel.Children.Add(_privacyConsent);

        var connectButton = Button("Подключиться", true);
        connectButton.Click += async (_, _) => await ConnectAsync();
        _connectPanel.Children.Add(connectButton);

        _connectStatus = new TextBlock
        {
            Text = "Для подключения устройства должны находиться в одной локальной сети.",
            Foreground = Brush("#a5b4bc"),
            FontSize = 12,
            TextWrapping = TextWrapping.Wrap
        };
        _connectPanel.Children.Add(_connectStatus);
        contentStack.Children.Add(_connectPanel);

        _sessionPanel = new StackPanel { Spacing = 12, IsVisible = false };
        var sessionHeader = new Grid
        {
            ColumnDefinitions = new ColumnDefinitions("*,Auto"),
            ColumnSpacing = 10
        };
        var titleStack = new StackPanel { Spacing = 3 };
        _sessionTitle = new TextBlock
        {
            Text = "Игровая сессия",
            FontSize = 21,
            FontWeight = FontWeight.Bold,
            Foreground = Brush("#eef4f7")
        };
        _editPermission = new TextBlock
        {
            Text = "Права листа: —",
            FontSize = 11.5,
            Foreground = Brush("#94b5af")
        };
        titleStack.Children.Add(_sessionTitle);
        titleStack.Children.Add(_editPermission);
        sessionHeader.Children.Add(titleStack);
        var disconnect = Button("Отключиться", false);
        disconnect.Click += async (_, _) => await DisconnectAsync();
        Grid.SetColumn(disconnect, 1);
        sessionHeader.Children.Add(disconnect);
        _sessionPanel.Children.Add(sessionHeader);

        var shareCard = Card();
        var shareStack = new StackPanel { Spacing = 6 };
        shareStack.Children.Add(Label("ЧТО ПОКАЗЫВАЕТ МАСТЕР"));
        _shareInfo = new TextBlock
        {
            Text = "Мастер пока ничего не показывает.",
            FontSize = 14,
            Foreground = Brush("#e5edf1"),
            TextWrapping = TextWrapping.Wrap
        };
        shareStack.Children.Add(_shareInfo);
        _mapPreview = new PlayerMapPreview
        {
            Height = 300,
            MinHeight = 180,
            ClipToBounds = true,
            IsVisible = false
        };
        shareStack.Children.Add(_mapPreview);
        shareCard.Child = shareStack;
        _sessionPanel.Children.Add(shareCard);

        _sessionBody = new Grid
        {
            ColumnDefinitions = new ColumnDefinitions("*,250"),
            ColumnSpacing = 14,
            RowDefinitions = new RowDefinitions("*")
        };

        var chatCard = Card();
        var chatStack = new Grid { RowDefinitions = new RowDefinitions("Auto,*,Auto"), RowSpacing = 10 };
        chatStack.Children.Add(Label("ЧАТ"));
        _messages = new StackPanel { Spacing = 7 };
        var messageScroll = new ScrollViewer
        {
            Content = _messages,
            VerticalScrollBarVisibility = Avalonia.Controls.Primitives.ScrollBarVisibility.Auto,
            HorizontalScrollBarVisibility = Avalonia.Controls.Primitives.ScrollBarVisibility.Disabled
        };
        Grid.SetRow(messageScroll, 1);
        chatStack.Children.Add(messageScroll);

        _compose = new Grid
        {
            ColumnDefinitions = new ColumnDefinitions("150,*,Auto"),
            ColumnSpacing = 7
        };
        _chatTarget = new ComboBox
        {
            ItemsSource = new[] { new ChatTarget("Общий чат", "general"), new ChatTarget("Мастеру лично", "gm") },
            SelectedIndex = 0,
            HorizontalAlignment = HorizontalAlignment.Stretch
        };
        _compose.Children.Add(_chatTarget);
        _messageInput = new TextBox
        {
            Watermark = "Написать сообщение…",
            Background = Brush("#14212a"),
            Foreground = Brush("#eef4f7")
        };
        Grid.SetColumn(_messageInput, 1);
        _compose.Children.Add(_messageInput);
        _sendButton = Button("Отправить", true);
        _sendButton.Click += async (_, _) => await SendMessageAsync();
        Grid.SetColumn(_sendButton, 2);
        _compose.Children.Add(_sendButton);
        Grid.SetRow(_compose, 2);
        chatStack.Children.Add(_compose);
        chatCard.Child = chatStack;
        _sessionBody.Children.Add(chatCard);

        _side = new StackPanel { Spacing = 10 };
        var rosterCard = Card();
        var rosterStack = new StackPanel { Spacing = 7 };
        rosterStack.Children.Add(Label("УЧАСТНИКИ"));
        _roster = new TextBlock
        {
            Text = "Загружаю список…",
            FontSize = 12.5,
            Foreground = Brush("#dce6eb"),
            TextWrapping = TextWrapping.Wrap
        };
        rosterStack.Children.Add(_roster);
        rosterCard.Child = rosterStack;
        _side.Children.Add(rosterCard);

        var characterCard = Card();
        var characterStack = new StackPanel { Spacing = 8 };
        characterStack.Children.Add(Label("МОЙ ПЕРСОНАЖ"));
        _characterSummary = new TextBlock
        {
            Text = "Мастер ещё не назначил тебе лист персонажа.",
            FontSize = 11.5,
            Foreground = Brush("#aebfc6"),
            TextWrapping = TextWrapping.Wrap
        };
        characterStack.Children.Add(_characterSummary);
        _characterName = Field("Имя персонажа", "только твой лист");
        characterStack.Children.Add(_characterName);
        _characterAppearance = Field("Вид / класс / подкласс", "человек / воин / чемпион");
        characterStack.Children.Add(_characterAppearance);
        _characterBackstory = MultiField("Предыстория, цели и союзники", 58);
        characterStack.Children.Add(_characterBackstory);
        _characterLevel = Field("Уровень (1–20)", "1");
        _characterArmorClass = Field("Класс брони", "10");
        _characterHitPoints = Field("Хиты: текущие / максимум / временные", "12, 12, 0");
        _characterSpeed = Field("Скорость", "30");
        _characterInitiative = Field("Инициатива", "0");
        _characterDarkvision = Field("Тёмное зрение", "0");
        _characterPassivePerception = Field("Пассивное восприятие", "10");
        _characterHitDice = Field("Кости хитов: кость, текущие, всего", "d8, 1, 1");
        _characterSpellcasting = Field("Магия: СлЗ, бонус атаки, 9 ячеек", "13, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0");
        _characterAbilities = Field("СИЛ, ЛОВ, ТЕЛ, ИНТ, МДР, ХАР", "10, 10, 10, 10, 10, 10");
        _characterSaves = Field("Спасброски (через запятую)", "str,dex");
        _characterSkills = MultiField("Навыки (через запятую)", 48);
        characterStack.Children.Add(Row(_characterLevel, _characterArmorClass));
        characterStack.Children.Add(_characterHitPoints);
        characterStack.Children.Add(Row(_characterSpeed, _characterInitiative));
        characterStack.Children.Add(Row(_characterDarkvision, _characterPassivePerception));
        characterStack.Children.Add(_characterHitDice);
        characterStack.Children.Add(_characterSpellcasting);
        characterStack.Children.Add(_characterAbilities);
        characterStack.Children.Add(_characterSaves);
        characterStack.Children.Add(_characterSkills);
        _characterEquipment = MultiField("Снаряжение", 66);
        characterStack.Children.Add(_characterEquipment);
        _characterCurrency = Field("Деньги", "медь / серебро / золото");
        characterStack.Children.Add(_characterCurrency);
        _characterAttacks = MultiField("Атаки", 66);
        characterStack.Children.Add(_characterAttacks);
        _characterSpells = MultiField("Заклинания", 66);
        characterStack.Children.Add(_characterSpells);
        _characterFeatures = MultiField("Умения и особенности", 66);
        characterStack.Children.Add(_characterFeatures);
        _characterFeats = MultiField("Черты и таланты", 66);
        characterStack.Children.Add(_characterFeats);
        _characterTraits = MultiField("Черты характера", 58);
        characterStack.Children.Add(_characterTraits);
        _characterNotes = MultiField("Личные заметки", 82);
        characterStack.Children.Add(_characterNotes);
        _saveCharacterButton = Button("Сохранить лист", true);
        _saveCharacterButton.IsEnabled = false;
        _saveCharacterButton.Click += async (_, _) => await SaveCharacterAsync();
        characterStack.Children.Add(_saveCharacterButton);
        _characterStatus = new TextBlock
        {
            Text = "Лист появится после назначения мастером.",
            FontSize = 10.5,
            Foreground = Brush("#91a7af"),
            TextWrapping = TextWrapping.Wrap
        };
        characterStack.Children.Add(_characterStatus);
        characterCard.Child = characterStack;
        _side.Children.Add(characterCard);

        var privacyCard = Card();
        privacyCard.Child = new TextBlock
        {
            Text = "Личные сообщения видят только их участники и мастер. Мастер может просматривать все переписки.",
            FontSize = 11.5,
            Foreground = Brush("#d5b17d"),
            TextWrapping = TextWrapping.Wrap
        };
        _side.Children.Add(privacyCard);

        Grid.SetColumn(_side, 1);
        _sessionBody.Children.Add(_side);
        _sessionPanel.Children.Add(_sessionBody);
        contentStack.Children.Add(_sessionPanel);
        content.Children.Add(new ScrollViewer
        {
            Content = contentStack,
            VerticalScrollBarVisibility = Avalonia.Controls.Primitives.ScrollBarVisibility.Auto,
            HorizontalScrollBarVisibility = Avalonia.Controls.Primitives.ScrollBarVisibility.Disabled
        });

        Content = root;
        SizeChanged += (_, _) => ApplyResponsiveLayout();
        ApplyResponsiveLayout();
        Closed += async (_, _) => await DisconnectAsync();
    }

    private void ApplyResponsiveLayout()
    {
        bool compact = Bounds.Width < 720;
        if (_compactLayout == compact && _sessionBody.ColumnDefinitions.Count == (compact ? 1 : 2))
            return;

        _compactLayout = compact;
        if (compact)
        {
            _sessionBody.ColumnDefinitions = new ColumnDefinitions("*");
            _sessionBody.RowDefinitions = new RowDefinitions("*,Auto");
            _sessionBody.Height = 520;
            Grid.SetColumn(_side, 0);
            Grid.SetRow(_side, 1);
            _sessionBody.ColumnSpacing = 0;
            _sessionBody.RowSpacing = 10;

            _compose.ColumnDefinitions = new ColumnDefinitions("*");
            _compose.RowDefinitions = new RowDefinitions("Auto,Auto,Auto");
            _compose.ColumnSpacing = 0;
            _compose.RowSpacing = 7;
            Grid.SetColumn(_chatTarget, 0);
            Grid.SetRow(_chatTarget, 0);
            Grid.SetColumn(_messageInput, 0);
            Grid.SetRow(_messageInput, 1);
            Grid.SetColumn(_sendButton, 0);
            Grid.SetRow(_sendButton, 2);
            _sendButton.HorizontalAlignment = HorizontalAlignment.Stretch;
            _messageInput.MinHeight = 42;
        }
        else
        {
            _sessionBody.ColumnDefinitions = new ColumnDefinitions("*,250");
            _sessionBody.RowDefinitions = new RowDefinitions("*");
            _sessionBody.Height = 520;
            Grid.SetColumn(_side, 1);
            Grid.SetRow(_side, 0);
            _sessionBody.ColumnSpacing = 14;
            _sessionBody.RowSpacing = 0;

            _compose.ColumnDefinitions = new ColumnDefinitions("150,*,Auto");
            _compose.RowDefinitions = new RowDefinitions("*");
            _compose.ColumnSpacing = 7;
            _compose.RowSpacing = 0;
            Grid.SetColumn(_chatTarget, 0);
            Grid.SetRow(_chatTarget, 0);
            Grid.SetColumn(_messageInput, 1);
            Grid.SetRow(_messageInput, 0);
            Grid.SetColumn(_sendButton, 2);
            Grid.SetRow(_sendButton, 0);
            _sendButton.HorizontalAlignment = HorizontalAlignment.Right;
            _messageInput.MinHeight = 0;
        }
    }

    private async System.Threading.Tasks.Task ConnectAsync()
    {
        if (_privacyConsent.IsChecked != true)
        {
            _connectStatus.Text = "Подтверди, что понимаешь правила видимости личных сообщений.";
            return;
        }

        if (!int.TryParse(_portInput.Text, out var port) || port < 1024 || port > 65535)
        {
            _connectStatus.Text = "Порт должен быть числом от 1024 до 65535.";
            return;
        }

        var client = new LanSessionClient();
        Action<string> disconnectedHandler = reason => OnDisconnected(client, reason);
        client.MessageReceived += OnServerMessage;
        client.Disconnected += disconnectedHandler;
        _disconnectedHandler = disconnectedHandler;
        _connectStatus.Text = _resumeToken == null
            ? "Подключаюсь…"
            : "Восстанавливаю прежнее подключение…";
        try
        {
            var welcome = await client.ConnectAsync(
                _hostInput.Text ?? "",
                port,
                _codeInput.Text ?? "",
                _nameInput.Text ?? "Игрок",
                _fingerprintInput.Text ?? "",
                _resumePlayerId,
                _resumeToken);

            _client = client;
            _resumePlayerId = welcome.PlayerId;
            _resumeToken = welcome.ResumeToken;
            _sessionTitle.Text = string.IsNullOrWhiteSpace(welcome.DisplayName)
                ? "Игровая сессия"
                : welcome.DisplayName;
            ApplyEditMode(welcome.EditMode);
            UpdateRoster(welcome.Players ?? Array.Empty<ConnectedPlayerInfo>());
            UpdateShare(welcome.Snapshot);
            UpdateCharacter(welcome.Character);
            AddMessage("Система", welcome.PrivacyNotice ?? "Подключение выполнено.");
            _connectPanel.IsVisible = false;
            _sessionPanel.IsVisible = true;
        }
        catch (Exception ex)
        {
            client.MessageReceived -= OnServerMessage;
            client.Disconnected -= disconnectedHandler;
            if (ReferenceEquals(_disconnectedHandler, disconnectedHandler))
                _disconnectedHandler = null;
            await client.DisposeAsync();
            if (ex.Message.Contains("Срок повторного подключения истёк", StringComparison.OrdinalIgnoreCase))
            {
                _resumePlayerId = null;
                _resumeToken = null;
                _connectStatus.Text = ex.Message + " Нажми «Подключиться» ещё раз.";
            }
            else
            {
                _connectStatus.Text = "Не удалось подключиться: " + ex.Message;
            }
        }
    }

    private async System.Threading.Tasks.Task DisconnectAsync()
    {
        var client = _client;
        _client = null;
        if (client != null)
        {
            client.MessageReceived -= OnServerMessage;
            if (_disconnectedHandler != null)
                client.Disconnected -= _disconnectedHandler;
            _disconnectedHandler = null;
            await client.DisposeAsync();
        }
        _resumePlayerId = null;
        _resumeToken = null;
        _sessionPanel.IsVisible = false;
        _connectPanel.IsVisible = true;
        _connectStatus.Text = "Отключено от игровой сессии.";
        UpdateCharacter(null);
        _currentEditMode = null;
        _editPermission.Text = "Права листа: —";
        _messages.Children.Clear();
        _messageCount = 0;
    }

    private async System.Threading.Tasks.Task SendMessageAsync()
    {
        var client = _client;
        if (client == null || !client.IsConnected) return;
        var text = _messageInput.Text?.Trim() ?? "";
        if (text.Length == 0) return;

        try
        {
            var target = _chatTarget.SelectedItem as ChatTarget;
            var targetId = target?.TargetId ?? "general";
            if (targetId == "general")
            {
                await client.SendChatAsync(text, "general");
            }
            else
            {
                await client.SendChatAsync(text, "private", targetId);
                if (targetId == "gm")
                    AddMessage("Вы → Мастер", text);
            }
            _messageInput.Text = "";
        }
        catch (Exception ex)
        {
            AddMessage("Ошибка", ex.Message);
        }
    }

    private void OnServerMessage(LanWireMessage message)
    {
        Dispatcher.UIThread.Post(() =>
        {
            switch (message.Type)
            {
                case "session.players":
                    UpdateRoster(message.Players ?? Array.Empty<ConnectedPlayerInfo>());
                    break;
                case "session.snapshot":
                    UpdateShare(message.Snapshot);
                    break;
                case "session.edit-mode":
                    ApplyEditMode(message.EditMode);
                    break;
                case "character.snapshot":
                    UpdateCharacter(message.Character);
                    break;
                case "character.update-accepted":
                    _characterStatus.Text = "Изменение принято мастером и сохранено.";
                    break;
                case "chat.message":
                    var sender = message.PlayerId == "gm"
                        ? "Мастер"
                        : (message.SenderName ?? "Игрок");
                    var line = message.Channel == "private"
                        ? (message.PlayerId == _client?.PlayerId
                            ? "Вы → " + PlayerName(message.RecipientPlayerId) 
                            : sender + " → вам")
                        : sender;
                    AddMessage(line, message.Text ?? "");
                    break;
                case "chat.sent":
                    break;
                case "error":
                    AddMessage("Система", message.Error ?? "Ошибка сервера.");
                    break;
            }
        });
    }

    private void OnDisconnected(LanSessionClient disconnected, string reason)
    {
        Dispatcher.UIThread.Post(() =>
        {
            // Ignore a late event from a client that has already been replaced.
            if (!ReferenceEquals(_client, disconnected)) return;
            _connectStatus.Text = reason +
                " Нажми «Подключиться» в течение 5 минут, чтобы восстановить прежнее участие и назначенный лист.";
            _sessionPanel.IsVisible = false;
            _connectPanel.IsVisible = true;
            _client = null;
            UpdateCharacter(null);
            _currentEditMode = null;
            _editPermission.Text = "Права листа: —";
            if (_disconnectedHandler != null)
                disconnected.Disconnected -= _disconnectedHandler;
            _disconnectedHandler = null;
            _ = DisposeDisconnectedClientAsync(disconnected);
        });
    }

    private static async System.Threading.Tasks.Task DisposeDisconnectedClientAsync(LanSessionClient client)
    {
        await System.Threading.Tasks.Task.Yield();
        try { await client.DisposeAsync(); } catch { }
    }

    private void UpdateRoster(IReadOnlyList<ConnectedPlayerInfo> players)
    {
        _players.Clear();
        _players.AddRange(players);
        _roster.Text = players.Count == 0
            ? "Пока нет участников."
            : string.Join(Environment.NewLine, players.Select((p, i) => (i + 1) + ". " + p.DisplayName));

        var targets = new List<ChatTarget>
        {
            new("Общий чат", "general"),
            new("Мастеру лично", "gm")
        };
        targets.AddRange(players
            .Where(p => p.Id != _client?.PlayerId)
            .Select(p => new ChatTarget(p.DisplayName + " · лично", p.Id)));
        var selected = _chatTarget.SelectedItem as ChatTarget;
        _chatTarget.ItemsSource = targets;
        var index = selected == null ? 0 : targets.FindIndex(t => t.TargetId == selected.TargetId);
        _chatTarget.SelectedIndex = index >= 0 ? index : 0;
    }

    private string PlayerName(string? playerId)
        => _players.FirstOrDefault(p => p.Id == playerId)?.DisplayName ?? "игроку";

    private void UpdateShare(PlayerSessionSnapshot? snapshot)
    {
        if (snapshot == null)
        {
            _shareInfo.Text = "Мастер пока ничего не показывает. Когда он включит трансляцию, она появится здесь.";
            return;
        }

        var parts = new List<string>();
        if (!string.IsNullOrWhiteSpace(snapshot.CurrentPresentation))
            parts.Add(snapshot.CurrentPresentation);
        if (!string.IsNullOrWhiteSpace(snapshot.CurrentText))
            parts.Add(snapshot.CurrentText);
        if (snapshot.Map != null)
            parts.Add("Карта: " + snapshot.Map.Name);
        else if (!string.IsNullOrWhiteSpace(snapshot.CurrentMapImage))
            parts.Add("Мастер передаёт игровую карту.");
        if (!string.IsNullOrWhiteSpace(snapshot.CurrentSceneImage))
            parts.Add("Мастер передаёт изображение сцены.");

        _mapPreview.SetSnapshot(snapshot.Map);
        _mapPreview.IsVisible = snapshot.Map != null;
        _shareInfo.Text = parts.Count == 0
            ? "Мастер пока ничего не показывает."
            : string.Join(Environment.NewLine, parts);
    }

    private async System.Threading.Tasks.Task SaveCharacterAsync()
    {
        var client = _client;
        var characterId = _characterId;
        if (client == null || string.IsNullOrWhiteSpace(characterId))
        {
            _characterStatus.Text = "Лист ещё не назначен мастером.";
            return;
        }

        var mode = _currentEditMode ?? CharacterEditMode.ViewOnly;
        var sent = 0;
        _savingCharacter = true;
        _characterStatus.Text = "Отправляю изменения мастеру…";
        try
        {
            async System.Threading.Tasks.Task Send(CharacterField field, string value)
            {
                if (!SessionAccessPolicy.CanEditCharacter(SessionRole.Player, mode, field))
                    return;
                await client.SendCharacterUpdateAsync(characterId, field, JsonSerializer.Serialize(value));
                sent++;
            }

            var appearance = (_characterAppearance.Text ?? "").Split('|', 3);
            var backstory = (_characterBackstory.Text ?? "").Split('\n', 3);
            var abilities = CanEdit(mode, CharacterField.AbilityScores)
                ? ParseNumberList(_characterAbilities.Text, 6, 1, 30, "Характеристики")
                : Array.Empty<int>();
            var hitPoints = CanEdit(mode, CharacterField.HitPoints)
                ? ParseNumberList(_characterHitPoints.Text, 3, 0, 9999, "Хиты")
                : Array.Empty<int>();
            var hitDiceParts = (_characterHitDice.Text ?? "").Split(',', 3);
            var hitDiceCounts = CanEdit(mode, CharacterField.HitDice)
                ? ParseNumberList(string.Join(",", hitDiceParts.Skip(1)), 2, 0, 99, "Кости хитов")
                : Array.Empty<int>();
            var spellcasting = CanEdit(mode, CharacterField.Spellcasting)
                ? ParseNumberList(_characterSpellcasting.Text, 11, -20, 50, "Магия")
                : Array.Empty<int>();
            if (spellcasting.Length == 11 &&
                (spellcasting[0] < 0 || spellcasting.Skip(2).Any(v => v < 0 || v > 20)))
                throw new InvalidOperationException("СлЗ должна быть от 0 до 50, ячейки — от 0 до 20.");

            await Send(CharacterField.Name, _characterName.Text ?? "");
            await Send(CharacterField.Appearance, JsonSerializer.Serialize(new
            {
                race = appearance.ElementAtOrDefault(0)?.Trim() ?? "",
                @class = appearance.ElementAtOrDefault(1)?.Trim() ?? "",
                subclass = appearance.ElementAtOrDefault(2)?.Trim() ?? ""
            }));
            await Send(CharacterField.Backstory, JsonSerializer.Serialize(new
            {
                background = backstory.ElementAtOrDefault(0)?.Trim() ?? "",
                goals = backstory.ElementAtOrDefault(1)?.Trim() ?? "",
                allies = backstory.ElementAtOrDefault(2)?.Trim() ?? ""
            }));
            await Send(CharacterField.Personality, _characterTraits.Text ?? "");

            if (abilities.Length == 6)
                await Send(CharacterField.AbilityScores, JsonSerializer.Serialize(new
                {
                    str = abilities[0], dex = abilities[1], con = abilities[2],
                    @int = abilities[3], wis = abilities[4], cha = abilities[5]
                }));
            await Send(CharacterField.SavingThrows, _characterSaves.Text ?? "");
            await Send(CharacterField.Skills, _characterSkills.Text ?? "");
            await Send(CharacterField.ArmorClass, _characterArmorClass.Text ?? "");
            if (hitPoints.Length == 3)
                await Send(CharacterField.HitPoints, JsonSerializer.Serialize(new
                {
                    hp = hitPoints[0], maxHp = hitPoints[1], tempHp = hitPoints[2]
                }));
            await Send(CharacterField.Level, _characterLevel.Text ?? "");
            await Send(CharacterField.Speed, _characterSpeed.Text ?? "");
            await Send(CharacterField.Initiative, _characterInitiative.Text ?? "");
            await Send(CharacterField.Darkvision, _characterDarkvision.Text ?? "");
            await Send(CharacterField.PassivePerception, _characterPassivePerception.Text ?? "");
            await Send(CharacterField.HitDice, JsonSerializer.Serialize(new
            {
                die = hitDiceParts.ElementAtOrDefault(0)?.Trim() ?? "",
                current = hitDiceCounts.ElementAtOrDefault(0),
                maximum = hitDiceCounts.ElementAtOrDefault(1)
            }));
            await Send(CharacterField.Spellcasting, spellcasting.Length == 11
                ? JsonSerializer.Serialize(new
                {
                    dc = spellcasting[0],
                    attack = spellcasting[1],
                    slots = spellcasting.Skip(2).ToArray()
                })
                : "");
            await Send(CharacterField.Inventory, _characterEquipment.Text ?? "");
            await Send(CharacterField.Currency, _characterCurrency.Text ?? "");
            await Send(CharacterField.Attacks, _characterAttacks.Text ?? "");
            await Send(CharacterField.Features, _characterFeatures.Text ?? "");
            await Send(CharacterField.Feats, _characterFeats.Text ?? "");
            await Send(CharacterField.Spells, _characterSpells.Text ?? "");
            await Send(CharacterField.Notes, _characterNotes.Text ?? "");

            _characterStatus.Text = sent == 0
                ? "Сейчас мастер разрешил только просмотр."
                : $"Отправлено полей: {sent}. Жду подтверждения мастера.";
        }
        catch (Exception ex)
        {
            _characterStatus.Text = "Не удалось отправить изменения: " + ex.Message;
        }
        finally
        {
            _savingCharacter = false;
            if (_pendingCharacterSnapshot != null)
            {
                var latest = _pendingCharacterSnapshot;
                _pendingCharacterSnapshot = null;
                UpdateCharacter(latest);
            }
        }
    }

    private static int[] ParseNumberList(string? text, int expected, int minimum, int maximum, string label)
    {
        var parts = (text ?? "").Split(new[] { ',', ';', ' ', '/' },
            StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        if (parts.Length != expected)
            throw new InvalidOperationException($"{label}: укажи {expected} чисел через запятую.");
        var values = new int[expected];
        for (var i = 0; i < expected; i++)
        {
            if (!int.TryParse(parts[i], out values[i]) || values[i] < minimum || values[i] > maximum)
                throw new InvalidOperationException($"{label}: значения должны быть от {minimum} до {maximum}.");
        }
        return values;
    }

    private void ApplyEditMode(CharacterEditMode? mode)
    {
        _currentEditMode = mode;
        _editPermission.Text = EditModeText(mode);
        var effective = mode ?? CharacterEditMode.ViewOnly;

        _characterName.IsEnabled = CanEdit(effective, CharacterField.Name);
        _characterAppearance.IsEnabled = CanEdit(effective, CharacterField.Appearance);
        _characterBackstory.IsEnabled = CanEdit(effective, CharacterField.Backstory);
        _characterLevel.IsEnabled = CanEdit(effective, CharacterField.Level);
        _characterArmorClass.IsEnabled = CanEdit(effective, CharacterField.ArmorClass);
        _characterHitPoints.IsEnabled = CanEdit(effective, CharacterField.HitPoints);
        _characterSpeed.IsEnabled = CanEdit(effective, CharacterField.Speed);
        _characterInitiative.IsEnabled = CanEdit(effective, CharacterField.Initiative);
        _characterDarkvision.IsEnabled = CanEdit(effective, CharacterField.Darkvision);
        _characterPassivePerception.IsEnabled = CanEdit(effective, CharacterField.PassivePerception);
        _characterHitDice.IsEnabled = CanEdit(effective, CharacterField.HitDice);
        _characterSpellcasting.IsEnabled = CanEdit(effective, CharacterField.Spellcasting);
        _characterAbilities.IsEnabled = CanEdit(effective, CharacterField.AbilityScores);
        _characterSaves.IsEnabled = CanEdit(effective, CharacterField.SavingThrows);
        _characterSkills.IsEnabled = CanEdit(effective, CharacterField.Skills);
        _characterEquipment.IsEnabled = CanEdit(effective, CharacterField.Inventory);
        _characterCurrency.IsEnabled = CanEdit(effective, CharacterField.Currency);
        _characterAttacks.IsEnabled = CanEdit(effective, CharacterField.Attacks);
        _characterSpells.IsEnabled = CanEdit(effective, CharacterField.Spells);
        _characterFeatures.IsEnabled = CanEdit(effective, CharacterField.Features);
        _characterFeats.IsEnabled = CanEdit(effective, CharacterField.Feats);
        _characterTraits.IsEnabled = CanEdit(effective, CharacterField.Personality);
        _characterNotes.IsEnabled = CanEdit(effective, CharacterField.Notes);

        _saveCharacterButton.IsEnabled = !string.IsNullOrWhiteSpace(_characterId) &&
            new[]
            {
                _characterName, _characterAppearance, _characterBackstory, _characterLevel,
                _characterArmorClass, _characterHitPoints, _characterSpeed, _characterInitiative,
                _characterDarkvision, _characterPassivePerception, _characterHitDice, _characterSpellcasting,
                _characterAbilities, _characterSaves, _characterSkills, _characterEquipment,
                _characterCurrency, _characterAttacks, _characterSpells, _characterFeatures,
                _characterFeats, _characterTraits, _characterNotes
            }.Any(control => control.IsEnabled);
    }

    private static bool CanEdit(CharacterEditMode mode, CharacterField field)
        => SessionAccessPolicy.CanEditCharacter(SessionRole.Player, mode, field);

    private void UpdateCharacter(PlayerVisibleCharacter? character)
    {
        if (_savingCharacter)
        {
            _pendingCharacterSnapshot = character;
            return;
        }

        _characterId = character?.Id;
        if (character == null)
        {
            _characterSummary.Text = "Мастер ещё не назначил тебе лист персонажа.";
            foreach (var control in new[]
            {
                _characterName, _characterAppearance, _characterBackstory, _characterLevel,
                _characterArmorClass, _characterHitPoints, _characterSpeed, _characterInitiative,
                _characterDarkvision, _characterPassivePerception, _characterHitDice, _characterSpellcasting,
                _characterAbilities, _characterSaves, _characterSkills, _characterEquipment,
                _characterCurrency, _characterAttacks, _characterSpells, _characterFeatures,
                _characterFeats, _characterTraits, _characterNotes
            }) control.Text = "";
            _characterStatus.Text = "Лист появится после назначения мастером.";
        }
        else
        {
            var identity = string.Join(" · ", new[] { character.Race, character.Class, character.Subclass }
                .Where(value => !string.IsNullOrWhiteSpace(value)));
            _characterSummary.Text =
                $"{character.Name} · {identity} · ур. {character.Level} · КД {character.ArmorClass} · " +
                $"ХП {character.CurrentHitPoints?.ToString() ?? "—"}/{character.MaximumHitPoints?.ToString() ?? "—"}";
            _characterName.Text = character.Name;
            _characterAppearance.Text = string.Join(" | ", new[] { character.Race, character.Class, character.Subclass });
            _characterBackstory.Text = string.Join(Environment.NewLine,
                new[] { character.Background, character.Goals, character.Allies });
            _characterLevel.Text = character.Level;
            _characterArmorClass.Text = character.ArmorClass.ToString();
            _characterHitPoints.Text = $"{character.CurrentHitPoints ?? 0}, {character.MaximumHitPoints ?? 0}, {character.TemporaryHitPoints}";
            _characterSpeed.Text = character.Speed.ToString();
            _characterInitiative.Text = character.Initiative.ToString();
            _characterDarkvision.Text = character.Darkvision.ToString();
            _characterPassivePerception.Text = character.PassivePerception.ToString();
            _characterHitDice.Text = $"{character.HitDice}, {character.HitDiceCurrent}, {character.HitDiceMaximum}";
            var slots = character.SpellSlots.Count == 9
                ? character.SpellSlots
                : Enumerable.Repeat(0, 9).ToArray();
            _characterSpellcasting.Text = string.Join(", ",
                new[] { character.SpellDifficultyClass, character.SpellAttackBonus }.Concat(slots));
            _characterAbilities.Text = string.Join(", ", new[]
            {
                character.Strength, character.Dexterity, character.Constitution,
                character.Intelligence, character.Wisdom, character.Charisma
            });
            _characterSaves.Text = character.SavingThrows;
            _characterSkills.Text = character.Skills;
            _characterEquipment.Text = character.Equipment;
            _characterCurrency.Text = character.Currency;
            _characterAttacks.Text = character.Attacks;
            _characterSpells.Text = character.Spells;
            _characterFeatures.Text = character.Features;
            _characterFeats.Text = character.Feats;
            _characterTraits.Text = character.Traits;
            _characterNotes.Text = character.Notes;
            _characterStatus.Text = "Это только твой лист. Изменения подтверждает компьютер мастера.";
        }
        ApplyEditMode(_currentEditMode);
    }

    private void AddMessage(string sender, string text)
    {
        var line = new StackPanel { Spacing = 2 };
        line.Children.Add(new TextBlock
        {
            Text = sender,
            FontSize = 10.5,
            FontWeight = FontWeight.Bold,
            Foreground = Brush("#78c8b5")
        });
        line.Children.Add(new TextBlock
        {
            Text = text,
            FontSize = 12.5,
            Foreground = Brush("#e4edf1"),
            TextWrapping = TextWrapping.Wrap
        });
        _messages.Children.Add(line);
        _messageCount++;
        while (_messageCount > 80 && _messages.Children.Count > 0)
        {
            _messages.Children.RemoveAt(0);
            _messageCount--;
        }
    }

    private static string EditModeText(CharacterEditMode? mode) => mode switch
    {
        CharacterEditMode.FullAccess => "Права листа: полный доступ",
        CharacterEditMode.LimitedAccess => "Права листа: ограниченное редактирование",
        CharacterEditMode.ViewOnly => "Права листа: только просмотр",
        _ => "Права листа: —"
    };

    private static TextBox Field(string label, string hint)
    {
        var box = new TextBox
        {
            Watermark = label + " · " + hint,
            Background = Brush("#1a2933"),
            Foreground = Brush("#eef4f7"),
            Padding = new Thickness(12, 9)
        };
        return box;
    }

    private static TextBox MultiField(string label, double minHeight)
    {
        var box = Field(label, "нажми, чтобы редактировать");
        box.AcceptsReturn = true;
        box.TextWrapping = TextWrapping.Wrap;
        box.MinHeight = minHeight;
        return box;
    }

    private static Control Row(Control first, Control second)
    {
        var grid = new Grid { ColumnDefinitions = new ColumnDefinitions("*,*"), ColumnSpacing = 8 };
        grid.Children.Add(first);
        Grid.SetColumn(second, 1);
        grid.Children.Add(second);
        return grid;
    }

    private static TextBlock Section(string text) => new()
    {
        Text = text,
        FontSize = 10.5,
        FontWeight = FontWeight.Bold,
        LetterSpacing = 1,
        Foreground = Brush("#81a9ad")
    };

    private static TextBlock Label(string text) => new()
    {
        Text = text,
        FontSize = 10,
        FontWeight = FontWeight.Bold,
        LetterSpacing = 0.9,
        Foreground = Brush("#82949e")
    };

    private static Border Card() => new()
    {
        Background = Brush("#1a2933"),
        BorderBrush = Brush("#2b3c47"),
        BorderThickness = new Thickness(1),
        CornerRadius = new CornerRadius(10),
        Padding = new Thickness(14)
    };

    private static Button Button(string text, bool primary) => new()
    {
        Content = text,
        Padding = new Thickness(14, 8),
        CornerRadius = new CornerRadius(8),
        Background = Brush(primary ? "#248c7a" : "#263640"),
        Foreground = Brush("#f0f5f6"),
        BorderBrush = Brush(primary ? "#3aa995" : "#3b4e59"),
        BorderThickness = new Thickness(1),
        FontSize = 12.5,
        FontWeight = primary ? FontWeight.Bold : FontWeight.Normal
    };

    private static SolidColorBrush Brush(string color) => new(Color.Parse(color));

    private sealed class ChatTarget
    {
        public ChatTarget(string label, string targetId)
        {
            Label = label;
            TargetId = targetId;
        }
        public string Label { get; }
        public string TargetId { get; }
        public override string ToString() => Label;
    }
}
