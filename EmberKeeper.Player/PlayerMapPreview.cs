using System;
using System.Globalization;
using System.IO;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Media;
using Avalonia.Media.Imaging;
using EmberKeeper.Networking;

namespace EmberKeeper.Player;

/// <summary>Player-side, non-interactive rendering of the map projection sent by the DM.</summary>
public sealed class PlayerMapPreview : Control
{
    private PlayerMapSnapshot? _snapshot;
    private Bitmap? _background;
    private string? _backgroundId;

    public void SetSnapshot(PlayerMapSnapshot? snapshot)
    {
        _snapshot = snapshot;
        var map = snapshot?.Map;
        var imageId = map?.BackgroundImageId;
        if (string.IsNullOrWhiteSpace(imageId))
        {
            _background = null;
            _backgroundId = null;
        }
        else if (!string.Equals(imageId, _backgroundId, StringComparison.Ordinal))
        {
            _backgroundId = imageId;
            _background = null;
            if (!string.IsNullOrWhiteSpace(map?.BackgroundImageBase64))
            {
                try
                {
                    var bytes = Convert.FromBase64String(map.BackgroundImageBase64);
                    if (bytes.Length <= 900 * 1024)
                        _background = new Bitmap(new MemoryStream(bytes));
                }
                catch { _background = null; }
            }
        }
        InvalidateVisual();
    }

    public override void Render(DrawingContext context)
    {
        base.Render(context);
        var bounds = Bounds;
        context.FillRectangle(Brush("#080e12"), bounds);

        var map = _snapshot;
        if (map == null || map.Columns <= 0 || map.Rows <= 0)
        {
            DrawCentered(context, "Мастер пока не показывает карту.", bounds);
            return;
        }

        var width = Math.Max(1, bounds.Width - 20);
        var height = Math.Max(1, bounds.Height - 20);
        var cell = Math.Min(width / map.Columns, height / map.Rows);
        if (!double.IsFinite(cell) || cell <= 0) return;

        var mapWidth = cell * map.Columns;
        var mapHeight = cell * map.Rows;
        var left = (bounds.Width - mapWidth) / 2;
        var top = (bounds.Height - mapHeight) / 2;
        var mapRect = new Rect(left, top, mapWidth, mapHeight);
        var gridLeft = left + map.GridOffsetX * cell;
        var gridTop = top + map.GridOffsetY * cell;

        context.PushClip(mapRect);
        context.FillRectangle(Brush("#111b21"), mapRect);
        if (_background != null)
        {
            var scale = map.BackgroundScale;
            if (scale <= 0.0001)
                scale = map.Columns * (double)Math.Max(1, map.GridSize) / Math.Max(1, _background.PixelSize.Width);
            var imageWidth = _background.PixelSize.Width * scale / Math.Max(1, map.GridSize) * cell;
            var imageHeight = _background.PixelSize.Height * scale / Math.Max(1, map.GridSize) * cell;
            if (double.IsFinite(imageWidth) && double.IsFinite(imageHeight) && imageWidth > 0 && imageHeight > 0)
                context.DrawImage(_background, new Rect(left, top, imageWidth, imageHeight));
        }

        var cellCount = map.Columns * map.Rows;
        for (var row = 0; row < map.Rows; row++)
        {
            for (var col = 0; col < map.Columns; col++)
            {
                var index = row * map.Columns + col;
                var visible = index < map.VisibleCells.Count && map.VisibleCells[index];
                var explored = index < map.ExploredCells.Count && map.ExploredCells[index];
                if (map.FogEnabled && !visible)
                {
                    var fog = explored
                        ? new SolidColorBrush(Color.FromArgb(190, 8, 15, 20))
                        : Brush("#05090d");
                    context.FillRectangle(fog,
                        new Rect(gridLeft + col * cell, gridTop + row * cell, cell + 0.5, cell + 0.5));
                }
                else if (_background == null)
                {
                    context.FillRectangle(Brush("#26383a"),
                        new Rect(gridLeft + col * cell, gridTop + row * cell, cell + 0.5, cell + 0.5));
                }
            }
        }

        foreach (var template in map.Templates)
        {
            var cx = gridLeft + (template.X + 0.5) * cell;
            var cy = gridTop + (template.Y + 0.5) * cell;
            var radius = Math.Max(2, template.SizeFeet / Math.Max(1, map.FeetPerCell) * cell / 2);
            var pen = new Pen(Brush("#82b9ad"), 1.5, new DashStyle(new[] { 4d, 3d }, 0));
            if (template.Kind == "square")
                context.DrawRectangle(null, pen, new Rect(cx - radius, cy - radius, radius * 2, radius * 2));
            else
                context.DrawEllipse(null, pen, new Point(cx, cy), radius, radius);
        }

        foreach (var prop in map.Props)
        {
            var x = gridLeft + prop.X * cell;
            var y = gridTop + prop.Y * cell;
            var size = Math.Max(5, prop.Cells * cell);
            context.FillRectangle(Brush("#b28d5a"), new Rect(x + 2, y + 2, Math.Max(4, size - 4), Math.Max(4, size - 4)));
        }

        foreach (var token in map.Tokens)
        {
            var size = Math.Max(9, token.Cells * cell * 0.78);
            var center = new Point(
                gridLeft + (token.X + token.Cells / 2) * cell,
                gridTop + (token.Y + token.Cells / 2) * cell);
            context.DrawEllipse(Brush(SafeColor(token.Color)), new Pen(Brush("#eaf2ef"), 1),
                center, size / 2, size / 2);
            if (cell >= 26 && !string.IsNullOrWhiteSpace(token.Name))
            {
                var label = token.Name.Length > 10 ? token.Name[..10] : token.Name;
                var text = new FormattedText(
                    label, CultureInfo.CurrentCulture, FlowDirection.LeftToRight,
                    new Typeface("Inter"), Math.Clamp(cell * 0.18, 8, 11), Brush("#f2f5f4"));
                context.DrawText(text, new Point(center.X - text.Width / 2, center.Y + size / 2 + 2));
            }
        }

        if (map.GridVisible && cell >= 8)
        {
            var gridPen = new Pen(new SolidColorBrush(Color.FromArgb(95, 220, 232, 230)), 0.7);
            for (var col = 0; col <= map.Columns; col++)
            {
                var x = gridLeft + col * cell;
                context.DrawLine(gridPen, new Point(x, gridTop), new Point(x, gridTop + mapHeight));
            }
            for (var row = 0; row <= map.Rows; row++)
            {
                var y = gridTop + row * cell;
                context.DrawLine(gridPen, new Point(gridLeft, y), new Point(gridLeft + mapWidth, y));
            }
        }

        context.PopClip();
        if (cellCount != map.VisibleCells.Count)
            DrawCentered(context, "Часть карты недоступна для отображения.", bounds);
    }

    private static void DrawCentered(DrawingContext context, string value, Rect bounds)
    {
        var text = new FormattedText(value, CultureInfo.CurrentCulture, FlowDirection.LeftToRight,
            new Typeface("Inter"), 12, Brush("#a8bbc1"));
        context.DrawText(text, new Point(
            Math.Max(8, (bounds.Width - text.Width) / 2),
            Math.Max(8, (bounds.Height - text.Height) / 2)));
    }

    private static string SafeColor(string? color)
    {
        if (color == null || color.Length != 7 || color[0] != '#') return "#d99b4a";
        for (var i = 1; i < color.Length; i++)
            if (!Uri.IsHexDigit(color[i])) return "#d99b4a";
        return color;
    }

    private static SolidColorBrush Brush(string value) => new(Color.Parse(value));
}
