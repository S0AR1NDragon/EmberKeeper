using System;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using Avalonia.Media.Imaging;
using EmberKeeper.Networking;

namespace EmberKeeper;

/// <summary>
/// Converts the master's in-memory map into a strictly player-safe projection.
/// It deliberately does not serialize MapDoc or any source path/reference/note.
/// </summary>
public static class PlayerMapSnapshotFactory
{
    private const int MaxCells = 2500;
    private const int MaxTokens = 100;
    private const int MaxProps = 80;
    private const int MaxTemplates = 80;
    private const int MaxBackgroundBytes = 900 * 1024;
    private static readonly Regex HexColor = new("^#[0-9a-fA-F]{6}$", RegexOptions.Compiled);
    private static readonly object BackgroundCacheLock = new();
    private static readonly System.Collections.Generic.Dictionary<string, CachedBackground> BackgroundCache =
        new(StringComparer.OrdinalIgnoreCase);
    private sealed record CachedBackground(long Length, DateTime LastWriteUtc, string Id, string Base64);

    public static PlayerMapSnapshot? Create(MapDoc? map)
    {
        if (map == null) return null;

        var columns = Math.Clamp(map.Cols, 1, 200);
        var rows = Math.Clamp(map.Rows, 1, 200);
        var total = columns * rows;
        if (total > MaxCells)
            return null;

        var visibility = MapVision.Compute(map);
        var visible = new bool[total];
        var explored = new bool[total];

        for (var y = 0; y < rows; y++)
        {
            for (var x = 0; x < columns; x++)
            {
                var i = y * columns + x;
                visible[i] = x < visibility.GetLength(0) &&
                             y < visibility.GetLength(1) &&
                             visibility[x, y];
                explored[i] = visible[i] || map.ExploredAt(x, y);
            }
        }

        bool TokenVisible(Token token)
        {
            if (!map.FogOn || !map.VisionMode) return true;
            var x0 = Math.Max(0, (int)Math.Floor(token.X));
            var y0 = Math.Max(0, (int)Math.Floor(token.Y));
            var x1 = Math.Min(columns - 1, (int)Math.Ceiling(token.X + token.Cells) - 1);
            var y1 = Math.Min(rows - 1, (int)Math.Ceiling(token.Y + token.Cells) - 1);
            for (var x = x0; x <= x1; x++)
                for (var y = y0; y <= y1; y++)
                    if (x < visibility.GetLength(0) && y < visibility.GetLength(1) && visibility[x, y])
                        return true;
            return false;
        }

        bool PositionVisible(double x, double y)
        {
            if (!map.FogOn || !map.VisionMode) return true;
            var col = (int)Math.Floor(x);
            var row = (int)Math.Floor(y);
            return col >= 0 && row >= 0 &&
                   col < visibility.GetLength(0) && row < visibility.GetLength(1) &&
                   visibility[col, row];
        }

        var tokens = map.ShowTokens
            ? map.Tokens
                .Where(t => t != null && !t.Hidden && TokenVisible(t))
                .Take(MaxTokens)
                .Select(t => new PlayerVisibleMapToken
                {
                    Id = SafeText(t.Id, 64),
                    Name = SafeText(t.Name, 48),
                    X = SafeNumber(t.X),
                    Y = SafeNumber(t.Y),
                    Cells = Math.Clamp(SafeNumber(t.Cells), 0.5, 6),
                    Color = HexColor.IsMatch(t.Color ?? "") ? t.Color : "#d99b4a",
                    Type = t.Type == "player" ? "player" : "token"
                }).ToArray()
            : Array.Empty<PlayerVisibleMapToken>();

        var props = map.ShowProps
            ? map.Props
                .Where(p => p != null && !p.Hidden && (p.AlwaysVisible || PositionVisible(p.X, p.Y)))
                .Take(MaxProps)
                .Select(p => new PlayerVisibleMapProp
                {
                    Name = SafeText(p.Name, 40),
                    Icon = SafeText(p.Icon, 16),
                    X = SafeNumber(p.X),
                    Y = SafeNumber(p.Y),
                    Cells = Math.Clamp(SafeNumber(p.Cells), 0.5, 8)
                }).ToArray()
            : Array.Empty<PlayerVisibleMapProp>();

        var templates = map.ShowTemplates
            ? map.Templates
                .Where(t => t != null && !t.Hidden && (t.AlwaysVisible || PositionVisible(t.X, t.Y)))
                .Take(MaxTemplates)
                .Select(t => new PlayerVisibleMapTemplate
                {
                    Kind = t.Kind is "circle" or "cone" or "line" or "square" ? t.Kind : "circle",
                    X = SafeNumber(t.X),
                    Y = SafeNumber(t.Y),
                    SizeFeet = Math.Clamp(SafeNumber(t.SizeFt), 0, 1000),
                    Angle = SafeNumber(t.Angle)
                }).ToArray()
            : Array.Empty<PlayerVisibleMapTemplate>();

        var background = CreateBackground(map.Background);

        return new PlayerMapSnapshot
        {
            Name = SafeText(map.Name, 80),
            BackgroundImageId = background.Id,
            BackgroundImageBase64 = background.Base64,
            BackgroundScale = SafeNumber(map.BgScale),
            GridOffsetX = Math.Clamp(SafeNumber(map.GridOffX), -100, 100),
            GridOffsetY = Math.Clamp(SafeNumber(map.GridOffY), -100, 100),
            Columns = columns,
            Rows = rows,
            GridSize = Math.Clamp(map.GridSize, 8, 300),
            FeetPerCell = Math.Clamp(map.FeetPerCell, 1, 100),
            GridShape = map.GridShape == "hex" ? "hex" : "square",
            GridVisible = map.GridVisible,
            FogEnabled = map.FogOn && map.VisionMode,
            VisibleCells = visible,
            ExploredCells = explored,
            Tokens = tokens,
            Props = props,
            Templates = templates
        };
    }

    private static (string? Id, string? Base64) CreateBackground(string? path)
    {
        if (string.IsNullOrWhiteSpace(path)) return (null, null);

        try
        {
            var info = new FileInfo(path);
            if (!info.Exists) return (null, null);

            lock (BackgroundCacheLock)
            {
                if (BackgroundCache.TryGetValue(path, out var cached) &&
                    cached.Length == info.Length && cached.LastWriteUtc == info.LastWriteTimeUtc)
                    return (cached.Id, cached.Base64);
            }

            // Ограничиваем ширину и итоговый размер. Приоритет — прислать фоновое изображение,
            // а не раздувать сообщения и память Player-клиента.
            foreach (var width in new[] { 1600, 1200, 900 })
            {
                var bitmap = ImageCache.Get(path, width);
                if (bitmap == null) break;

                using var output = new MemoryStream();
                bitmap.Save(output);
                if (output.Length > MaxBackgroundBytes) continue;

                var bytes = output.ToArray();
                var id = Convert.ToHexString(SHA256.HashData(bytes));
                var base64 = Convert.ToBase64String(bytes);
                lock (BackgroundCacheLock)
                    BackgroundCache[path] = new CachedBackground(info.Length, info.LastWriteTimeUtc, id, base64);
                return (id, base64);
            }
        }
        catch { }

        return (null, null);
    }

    private static string SafeText(string? value, int maxLength)
    {
        if (string.IsNullOrWhiteSpace(value)) return "";
        return new string(value.Where(c => !char.IsControl(c)).Take(maxLength).ToArray());
    }

    private static double SafeNumber(double value)
        => double.IsFinite(value) ? Math.Clamp(value, -10000, 10000) : 0;
}
