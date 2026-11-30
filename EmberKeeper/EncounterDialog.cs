using System;
using System.Collections.Generic;
using System.Linq;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Input;
using Avalonia.Layout;
using Avalonia.Media;

namespace EmberKeeper;

/// <summary>Настройки стычки перед генерацией: сложность, состав, расстановка, ландшафт.</summary>
public sealed class EncounterDialog : Window
{
    private readonly EncounterConfig _cfg;
    private readonly List<(Button Btn, Func<string> Get)> _pills = new();

    public EncounterConfig? Result { get; private set; }

    public EncounterDialog(EncounterConfig? initial = null)
    {
        _cfg = initial?.Copy() ?? new EncounterConfig();
        Title = "Настройки стычки";
        Width = 620;
        Height = 660;
        CanResize = false;
        WindowStartupLocation = WindowStartupLocation.CenterOwner;
        SystemDecorations = SystemDecorations.None;
        TransparencyLevelHint = new[] { WindowTransparencyLevel.Transparent };
        Background = Brushes.Transparent;

        var root = new Border
        {
            Background = Pal.B("#15110e"),
            BorderBrush = Pal.B("#2a211a"),
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(14),
        };
        var grid = new Grid { RowDefinitions = RowDefinitions.Parse("Auto,*,Auto") };

        // заголовок
        var titleRow = new Grid { ColumnDefinitions = new ColumnDefinitions("Auto,*,Auto"), Margin = new Thickness(18, 14, 14, 8) };
        var logo = Brand.Image(26);
        logo.Width = 26; logo.Height = 26; logo.VerticalAlignment = VerticalAlignment.Center;
        titleRow.Children.Add(logo);
        var tb = new TextBlock
        {
            Text = "Стычка", FontFamily = new FontFamily(Fonts.Heading), FontSize = 20,
            FontWeight = FontWeight.Bold, Foreground = Pal.B("#f6e7cf"),
            VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(10, 0, 0, 0),
        };
        Grid.SetColumn(tb, 1); titleRow.Children.Add(tb);
        var close = new Button
        {
            Content = "✕", FontSize = 14, Width = 34, Height = 34,
            Background = Brushes.Transparent, Foreground = Pal.B("#b9a68f"),
            HorizontalContentAlignment = HorizontalAlignment.Center, VerticalContentAlignment = VerticalAlignment.Center,
        };
        close.Click += (_, _) => { Result = null; Close(); };
        Grid.SetColumn(close, 2); titleRow.Children.Add(close);
        Grid.SetRow(titleRow, 0); grid.Children.Add(titleRow);
        titleRow.PointerPressed += (_, e) => { if (e.GetCurrentPoint(this).Properties.IsLeftButtonPressed) BeginMoveDrag(e); };

        var (pc, lvl) = RandomTables.Party();
        var content = new StackPanel { Spacing = 12, Margin = new Thickness(18, 0, 18, 1) };
        content.Children.Add(new TextBlock
        {
            Text = $"Партия: {pc} гер. · средний уровень {lvl}. Сложность боя считается по бюджету опыта.",
            FontSize = 12, Foreground = Pal.B("#9c8b78"), TextWrapping = TextWrapping.Wrap,
        });

        content.Children.Add(Section("Сложность боя"));
        content.Children.Add(Pills(RandomTables.Difficulties, () => _cfg.Difficulty, v => _cfg.Difficulty = v));
        content.Children.Add(Section("Состав врагов"));
        content.Children.Add(Pills(RandomTables.Compositions, () => _cfg.Composition, v => _cfg.Composition = v));
        content.Children.Add(Section("Как они расположатся"));
        content.Children.Add(Pills(RandomTables.Placements, () => _cfg.Placement, v => _cfg.Placement = v));
        content.Children.Add(Section("Ландшафт / фон карты"));
        content.Children.Add(Pills(RandomTables.Landscapes, () => _cfg.Landscape, v => _cfg.Landscape = v));

        var check = new CheckBox
        {
            Content = "Создать новую карту с фоном и разместить на ней",
            IsChecked = _cfg.CreateMap,
            Foreground = Pal.B("#e9dccb"), FontSize = 13, Margin = new Thickness(0, 4, 0, 0),
        };
        check.IsCheckedChanged += (_, _) => _cfg.CreateMap = check.IsChecked == true;
        content.Children.Add(check);

        var scroll = new ScrollViewer
        {
            Content = content,
            VerticalScrollBarVisibility = Avalonia.Controls.Primitives.ScrollBarVisibility.Auto,
            Margin = new Thickness(0, 4, 0, 0),
        };
        Grid.SetRow(scroll, 1);
        grid.Children.Add(scroll);

        var buttons = new StackPanel
        {
            Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Right,
            Spacing = 8, Margin = new Thickness(18, 10, 18, 16),
        };
        var cancel = Btn("Отмена", false);
        cancel.Click += (_, _) => { Result = null; Close(); };
        var ok = Btn("Сгенерировать", true);
        ok.Click += (_, _) => { Result = _cfg.Copy(); Close(); };
        buttons.Children.Add(cancel);
        buttons.Children.Add(ok);
        Grid.SetRow(buttons, 2);
        grid.Children.Add(buttons);

        Refresh();
        root.Child = grid;
        Content = root;
    }

    private static Control Section(string text) => new TextBlock
    {
        Text = text.ToUpperInvariant(), FontSize = 10, LetterSpacing = 0.8,
        FontWeight = FontWeight.Bold, Foreground = Pal.B("#8d7a66"), Margin = new Thickness(0, 6, 0, 0),
    };

    private Control Pills(string[] values, Func<string> get, Action<string> set)
    {
        var wrap = new WrapPanel { Orientation = Orientation.Horizontal };
        foreach (var v in values)
        {
            var b = new Button
            {
                Content = v, FontSize = 12, Padding = new Thickness(12, 6),
                Margin = new Thickness(0, 0, 6, 6), CornerRadius = new CornerRadius(9),
                Background = Pal.B("#1c1714"), BorderBrush = Pal.B("#2a211a"),
                BorderThickness = new Thickness(1), Foreground = Pal.B("#d8c8b2"),
            };
            var val = v;
            b.Click += (_, _) => { set(val); Refresh(); };
            _pills.Add((b, () => get()));
            wrap.Children.Add(b);
        }
        return wrap;
    }

    private void Refresh()
    {
        foreach (var (b, get) in _pills)
        {
            bool on = string.Equals(b.Content as string, get(), StringComparison.Ordinal);
            b.Background = on ? Pal.B("#d99b4a") : Pal.B("#1c1714");
            b.Foreground = on ? Pal.B("#1a120c") : Pal.B("#d8c8b2");
        }
    }

    private static Button Btn(string text, bool accent) => new()
    {
        Content = text, Padding = new Thickness(16, 9), FontSize = 13,
        CornerRadius = new CornerRadius(9), FontWeight = FontWeight.SemiBold,
        Background = accent ? Pal.B("#d99b4a") : Pal.B("#1c1714"),
        Foreground = accent ? Pal.B("#1a120c") : Pal.B("#d8c8b2"),
        BorderBrush = accent ? Brushes.Transparent : Pal.B("#2a211a"),
        BorderThickness = new Thickness(accent ? 0 : 1),
    };
}
