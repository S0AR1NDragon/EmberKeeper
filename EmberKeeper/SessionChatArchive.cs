using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.Json;
using EmberKeeper.Networking;

namespace EmberKeeper;

/// <summary>
/// Master-side, campaign-local chat archive. It is intentionally not part of the shared Player protocol.
/// JSONL keeps appends cheap and allows recovery of earlier messages if the final write is interrupted.
/// </summary>
public sealed record SessionChatArchiveEntry
{
    public int Version { get; init; } = 1;
    public string CampaignId { get; init; } = "";
    public string CampaignName { get; init; } = "";
    public string SessionId { get; init; } = "";
    public string SenderId { get; init; } = "";
    public string SenderName { get; init; } = "";
    public string Channel { get; init; } = "general";
    public string? RecipientPlayerId { get; init; }
    public string? RecipientName { get; init; }
    public string Text { get; init; } = "";
    public DateTimeOffset SentAt { get; init; }
}

public sealed class SessionChatArchive
{
    public const int DefaultRecentLimit = 500;
    public const int MaxArchiveEntries = 50000;
    private const long MaxArchiveBytes = 32L * 1024 * 1024;
    private const int CompactToEntries = 30000;
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true,
        MaxDepth = 16
    };

    private readonly object _sync = new();
    private readonly string _campaignId;
    private readonly string _campaignName;

    public SessionChatArchive(string campaignDirectory, string campaignId, string campaignName)
    {
        if (string.IsNullOrWhiteSpace(campaignDirectory))
            throw new ArgumentException("Не задан каталог кампании.", nameof(campaignDirectory));

        var root = Path.GetFullPath(campaignDirectory);
        Directory.CreateDirectory(root);
        FilePath = Path.Combine(root, "chat-history.jsonl");
        _campaignId = Clean(campaignId, 120);
        _campaignName = Clean(campaignName, 120);
    }

    public string FilePath { get; }

    /// <summary>Appends one message. A disk error is reported to the caller and never crashes the game session.</summary>
    public bool Append(SessionChatReceived message)
    {
        if (message == null || string.IsNullOrWhiteSpace(message.Text))
            return false;

        var entry = new SessionChatArchiveEntry
        {
            CampaignId = _campaignId,
            CampaignName = _campaignName,
            SessionId = Clean(message.SessionId, 80),
            SenderId = Clean(message.SenderId, 80),
            SenderName = Clean(message.SenderName, 80),
            Channel = string.Equals(message.Channel, "private", StringComparison.OrdinalIgnoreCase)
                ? "private" : "general",
            RecipientPlayerId = CleanNullable(message.RecipientPlayerId, 80),
            RecipientName = CleanNullable(message.RecipientName, 80),
            Text = Clean(message.Text, LanSessionHost.MaxChatLength),
            SentAt = message.SentAt == default ? DateTimeOffset.UtcNow : message.SentAt
        };

        if (entry.Text.Length == 0 || entry.SenderName.Length == 0)
            return false;

        lock (_sync)
        {
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(FilePath)!);
                var line = JsonSerializer.Serialize(entry, JsonOptions);
                using (var stream = new FileStream(FilePath, FileMode.Append, FileAccess.Write, FileShare.Read))
                using (var writer = new StreamWriter(stream, new UTF8Encoding(false)))
                {
                    writer.WriteLine(line);
                    writer.Flush();
                }

                var info = new FileInfo(FilePath);
                if (info.Exists && info.Length > MaxArchiveBytes)
                    CompactLocked();
                return true;
            }
            catch
            {
                return false;
            }
        }
    }

    /// <summary>Returns the newest entries in chronological order. Malformed lines are skipped.</summary>
    public IReadOnlyList<SessionChatArchiveEntry> LoadRecent(int limit = DefaultRecentLimit)
    {
        limit = Math.Clamp(limit, 1, MaxArchiveEntries);
        lock (_sync)
        {
            try
            {
                if (!File.Exists(FilePath))
                    return Array.Empty<SessionChatArchiveEntry>();
                return ReadRecentLocked(limit);
            }
            catch
            {
                return Array.Empty<SessionChatArchiveEntry>();
            }
        }
    }

    /// <summary>Replaces the campaign archive during an explicit campaign import.</summary>
    public bool ReplaceAll(IEnumerable<SessionChatArchiveEntry> entries)
    {
        if (entries == null) return false;
        lock (_sync)
        {
            var temp = FilePath + ".tmp";
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(FilePath)!);
                var safeEntries = entries
                    .Where(e => e != null && !string.IsNullOrWhiteSpace(e.Text))
                    .TakeLast(MaxArchiveEntries)
                    .Select(SanitizeImported)
                    .ToArray();

                using (var stream = new FileStream(temp, FileMode.Create, FileAccess.Write, FileShare.None))
                using (var writer = new StreamWriter(stream, new UTF8Encoding(false)))
                {
                    foreach (var entry in safeEntries)
                        writer.WriteLine(JsonSerializer.Serialize(entry, JsonOptions));
                    writer.Flush();
                }
                File.Move(temp, FilePath, true);
                if (new FileInfo(FilePath).Length > MaxArchiveBytes)
                    CompactLocked();
                return true;
            }
            catch
            {
                try { if (File.Exists(temp)) File.Delete(temp); } catch { }
                return false;
            }
        }
    }

    private IReadOnlyList<SessionChatArchiveEntry> ReadRecentLocked(int limit)
    {
        var recent = new Queue<SessionChatArchiveEntry>(Math.Min(limit, 2048));
        using var reader = new StreamReader(FilePath, Encoding.UTF8, true);
        string? line;
        while ((line = reader.ReadLine()) != null)
        {
            if (line.Length == 0 || line.Length > 30000)
                continue;
            try
            {
                var entry = JsonSerializer.Deserialize<SessionChatArchiveEntry>(line, JsonOptions);
                if (entry == null || string.IsNullOrWhiteSpace(entry.Text))
                    continue;
                if (recent.Count == limit)
                    recent.Dequeue();
                recent.Enqueue(entry);
            }
            catch (JsonException)
            {
                // A truncated or damaged JSONL line must not hide earlier archived messages.
            }
        }
        return recent.ToArray();
    }

    private void CompactLocked()
    {
        var temp = FilePath + ".compact.tmp";
        try
        {
            var recent = ReadRecentLocked(CompactToEntries).ToList();
            while (true)
            {
                using (var stream = new FileStream(temp, FileMode.Create, FileAccess.Write, FileShare.None))
                using (var writer = new StreamWriter(stream, new UTF8Encoding(false)))
                {
                    foreach (var entry in recent)
                        writer.WriteLine(JsonSerializer.Serialize(entry, JsonOptions));
                    writer.Flush();
                }

                var compactedBytes = new FileInfo(temp).Length;
                if (compactedBytes <= MaxArchiveBytes || recent.Count <= 1)
                {
                    File.Move(temp, FilePath, true);
                    return;
                }

                // Preserve the newest messages while reducing the file below the hard size cap.
                var removeCount = Math.Max(1, recent.Count / 4);
                recent.RemoveRange(0, removeCount);
            }
        }
        catch
        {
            try { if (File.Exists(temp)) File.Delete(temp); } catch { }
        }
    }

    private static SessionChatArchiveEntry SanitizeImported(SessionChatArchiveEntry entry) => entry with
    {
        Version = 1,
        CampaignId = Clean(entry.CampaignId, 120),
        CampaignName = Clean(entry.CampaignName, 120),
        SessionId = Clean(entry.SessionId, 80),
        SenderId = Clean(entry.SenderId, 80),
        SenderName = Clean(entry.SenderName, 80),
        Channel = string.Equals(entry.Channel, "private", StringComparison.OrdinalIgnoreCase)
            ? "private" : "general",
        RecipientPlayerId = CleanNullable(entry.RecipientPlayerId, 80),
        RecipientName = CleanNullable(entry.RecipientName, 80),
        Text = Clean(entry.Text, LanSessionHost.MaxChatLength)
    };

    private static string Clean(string? value, int limit)
    {
        if (string.IsNullOrEmpty(value)) return "";
        return new string(value.Where(c => !char.IsControl(c) || c == '\n' || c == '\t')
            .Take(limit).ToArray()).Trim();
    }

    private static string? CleanNullable(string? value, int limit)
        => string.IsNullOrWhiteSpace(value) ? null : Clean(value, limit);
}

/// <summary>Persistence regression tests run by the existing headless CI self-test.</summary>
public static class SessionChatArchiveSelfTest
{
    public static void Run()
    {
        var root = Path.Combine(Path.GetTempPath(), "emberkeeper-chat-selftest-" + Guid.NewGuid().ToString("N"));
        try
        {
            var archive = new SessionChatArchive(root, "test-campaign", "Тестовая кампания");
            var first = new SessionChatReceived(
                "p1", "Алиса", "general", null, "Привет группе",
                DateTimeOffset.Parse("2026-12-01T10:00:00Z"), null, "session-one");
            var second = new SessionChatReceived(
                "p1", "Алиса", "private", "p2", "Личное сообщение",
                DateTimeOffset.Parse("2026-12-01T10:01:00Z"), "Боб", "session-one");
            var master = new SessionChatReceived(
                "gm", "Мастер", "private", "p1", "Ответ мастера",
                DateTimeOffset.Parse("2026-12-01T10:02:00Z"), "Алиса", "session-one");

            if (!archive.Append(first) || !archive.Append(second) || !archive.Append(master))
                throw new InvalidOperationException("Не удалось записать тестовые сообщения.");

            File.AppendAllText(archive.FilePath, "{damaged-line" + Environment.NewLine);
            var loaded = archive.LoadRecent(10);
            if (loaded.Count != 3)
                throw new InvalidOperationException("Архив не восстановил все корректные строки после повреждённой записи.");
            if (loaded[0].Text != "Привет группе" ||
                loaded[1].Channel != "private" ||
                loaded[1].RecipientName != "Боб" ||
                loaded[2].SenderId != "gm")
                throw new InvalidOperationException("Архив потерял порядок, канал или адресата сообщения.");

            var importedRoot = Path.Combine(root, "imported");
            var imported = new SessionChatArchive(importedRoot, "imported-campaign", "Импорт");
            if (!imported.ReplaceAll(loaded))
                throw new InvalidOperationException("Не удалось импортировать архив.");
            var roundTrip = imported.LoadRecent(10);
            if (roundTrip.Count != loaded.Count || roundTrip[1].Text != "Личное сообщение")
                throw new InvalidOperationException("Не удалось восстановить историю после импорта.");

            var bundleJson = JsonSerializer.Serialize(new CampaignBundle
            {
                Version = 2,
                ChatHistory = roundTrip.ToList()
            });
            var bundle = JsonSerializer.Deserialize<CampaignBundle>(bundleJson);
            if (bundle?.ChatHistory?.Count != 3 || bundle.ChatHistory[1].RecipientName != "Боб")
                throw new InvalidOperationException("История чата не пережила сериализацию экспорта кампании.");

            var limited = archive.LoadRecent(2);
            if (limited.Count != 2 || limited[0].Text != "Личное сообщение")
                throw new InvalidOperationException("Ограниченная загрузка архива работает неверно.");
        }
        finally
        {
            try { if (Directory.Exists(root)) Directory.Delete(root, true); } catch { }
        }
    }
}
