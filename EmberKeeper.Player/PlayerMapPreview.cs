using System;
using System.Globalization;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Media;
using EmberKeeper.Networking;

namespace EmberKeeper.Player;

/// <summary>Player-side, non-interactive rendering of the map projection sent by the DM.</summary>
public sealed class PlayerMapPreview : Control
{
    private PlayerMapSnapshot? _snapshot;

    public void SetSnapshot(PlayerMapSnapshot? snapshot)
    {
        _snapshot = snapshot;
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
        context.FillRectangle(Brush("#111b21"), new Rect(left, top, mapWidth, mapHeight));

        var cellCount = map.Columns * map.Rows;
        for (var row = 0; row < map.Rows; row++)
        {
            for (var col = 0; col < map.Columns; col++)
            {
                var index = row * map.Columns + col;
                var visible = index < map.VisibleCells.Count && map.VisibleCells[index];
                var explored = index < map.ExploredCells.Count && map.ExploredCells[index];
                var fill = !map.FogEnabled || visible
                    ? "#26383a"
                    : explored ? "#172126" : "#05090d";
                context.FillRectangle(Brush(fill),
                    new Rect(left + col * cell, top + row * cell, cell + 0.5, cell + 0.5));
            }
        }

        foreach (var template in map.Templates)
        {
            var cx = left + (template.X + 0.5) * cell;
            var cy = top + (template.Y + 0.5) * cell;
            var radius = Math.Max(2, template.SizeFeet / Math.Max(1, map.FeetPerCell) * cell / 2);
            var pen = new Pen(Brush("#82b9ad"), 1.5, new DashStyle(new[] { 4d, 3d }, 0));
            if (template.Kind == "square")
                context.DrawRectangle(null, pen, new Rect(cx - radius, cy - radius, radius * 2, radius * 2));
            else
                context.DrawEllipse(null, pen, new Point(cx, cy), radius, radius);
        }

        foreach (var prop in map.Props)
        {
            var x = left + prop.X * cell;
            var y = top + prop.Y * cell;
            var size = Math.Max(5, prop.Cells * cell);
            context.FillRectangle(Brush("#b28d5a"), new Rect(x + 2, y + 2, Math.Max(4, size - 4), Math.Max(4, size - 4)));
        }

        foreach (var token in map.Tokens)
        {
            var size = Math.Max(9, token.Cells * cell * 0.78);
            var center = new Point(
                left + (token.X + token.Cells / 2) * cell,
                top + (token.Y + token.Cells / 2) * cell);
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
                var x = left + col * cell;
                context.DrawLine(gridPen, new Point(x, top), new Point(x, top + mapHeight));
            }
            for (var row = 0; row <= map.Rows; row++)
            {
                var y = top + row * cell;
                context.DrawLine(gridPen, new Point(left, y), new Point(left + mapWidth, y));
            }
        }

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
