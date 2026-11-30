using System;
using System.Collections.Generic;
using System.Linq;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Controls.Templates;
using Avalonia.Interactivity;
using Avalonia.Layout;
using Avalonia.Media;

namespace EmberKeeper;

/// <summary>Личный бестиарий мастера: свои монстры, добавление и правка.</summary>
public sealed class HomebrewBestiaryPage : UserControl
{
    public Action<HomebrewMonster>? ToMap;

    private List<HomebrewMonster> _all = new();
    private HomebrewMonster? _cur;
    private string _q = "";

    private readonly TextBox _search;
    private readonly ListBox _list;
    private readonly StackPanel _editor;
    private TextBox _fName = null!, _fSize = null!, _fType = null!, _fCr = null!, _fAc = null!, _fHp = null!, _fSpeed = null!;
    private TextBox _fAttacks = null!, _fFeatures = null!, _fNotes = null!;
    private TextBlock _status = null!;

    public HomebrewBestiaryPage()
    {
        _all = HomebrewBestiaryStore.Load();

        var root = new Grid { Margin = new Thickness(22, 18, 22, 12), RowDefinitions = RowDefinitions.Parse("Auto,Auto,*") };

        var title = new TextBlock
        {
            Text = "Мой бестиарий",
            FontFamily = new FontFamily(Fonts.Heading),
            FontSize = 28,
            FontWeight = FontWeight.Bold,
            Foreground = Pal.B("#f6e7cf"),
        };
        root.Children.Add(title);

        var bar = new Grid { ColumnDefinitions = new ColumnDefinitions("320,Auto,*,Auto"), Margin = new Thickness(0, 12, 0, 10) };
        _search = new TextBox
        {
            Watermark = "Поиск своих монстров…",
            Background = Pal.B("#1c1714"), Foreground = Pal.B("#efe3d2"),
            BorderBrush = Pal.B("#2a211a"), CornerRadius = new CornerRadius(10),
            Padding = new Thickness(12, 9), Margin = new Thickness(0, 0, 10, 0),
        };
        _search.TextChanged += (_, _) => { _q = _search.Text ?? ""; RefreshList(); };
        bar.Children.Add(_search);

        var add = Tool("＋ Новый", OnNew);
        Grid.SetColumn(add, 1);
        bar.Children.Add(add);
        var save = Gold("Сохранить", OnSave);
        Grid.SetColumn(save, 3);
        bar.Children.Add(save);
        Grid.SetRow(bar, 1);
        root.Children.Add(bar);

        var split = new Grid { ColumnDefinitions = new ColumnDefinitions("330,*") };
        Grid.SetRow(split, 2);
        root.Children.Add(split);

        _list = new ListBox
        {
            Background = Pal.B("#1c1714"),
            BorderBrush = Pal.B("#2a211a"),
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(12),
            Margin = new Thickness(0, 0, 14, 0),
            Padding = new Thickness(4),
        };
        _list.ItemTemplate = new FuncDataTemplate<HomebrewMonster>((m, _) =>
        {
            var sp = new StackPanel { Margin = new Thickness(10, 7), Spacing = 1 };
            sp.Children.Add(new TextBlock { Text = m.Name, FontSize = 13.5, FontWeight = FontWeight.SemiBold, Foreground = Pal.B("#f6e7cf") });
            sp.Children.Add(new TextBlock { Text = m.Subtitle, FontSize = 10.5, Foreground = Pal.B("#9c8b78") });
            return sp;
        }, true);
        _list.SelectionChanged += (_, _) => { if (_list.SelectedItem is HomebrewMonster m) LoadToForm(m); };
        split.Children.Add(_list);

        _editor = new StackPanel { Spacing = 8 };
        var scroll = new ScrollViewer { Content = _editor, VerticalScrollBarVisibility = Avalonia.Controls.Primitives.ScrollBarVisibility.Auto };
        Grid.SetColumn(scroll, 1);
        split.Children.Add(scroll);

        _fName = Field("Название");
        _fSize = Field("Размер (например, Средний)");
        _fType = Field("Тип (Зверь, Нежить, Гуманоид…)");
        _fCr = Field("Опасность (0, 1/2, 3…)");
        _fAc = Field("Класс защиты");
        _fHp = Field("Хиты");
        _fSpeed = Field("Скорость");

        var grid = new Grid { ColumnDefinitions = new ColumnDefinitions("*,*,*"), RowDefinitions = RowDefinitions.Parse("Auto,Auto,Auto") };
        AddCell(grid, "Название", _fName, 0, 0, 2);
        AddCell(grid, "Размер", _fSize, 1, 0);
        AddCell(grid, "Тип", _fType, 1, 1);
        AddCell(grid, "Опасность", _fCr, 1, 2);
        AddCell(grid, "Класс защиты", _fAc, 2, 0);
        AddCell(grid, "Хиты", _fHp, 2, 1);
        AddCell(grid, "Скорость", _fSpeed, 2, 2);
        _editor.Children.Add(grid);

        _fAttacks = Field("Атаки и приёмы", 96);
        _fFeatures = Field("Особенности", 96);
        _fNotes = Field("Заметки", 80);
        _editor.Children.Add(Label("Атаки и приёмы"));
        _editor.Children.Add(_fAttacks);
        _editor.Children.Add(Label("Особенности"));
        _editor.Children.Add(_fFeatures);
        _editor.Children.Add(Label("Заметки"));
        _editor.Children.Add(_fNotes);

        var actions = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8, Margin = new Thickness(0, 6, 0, 10) };
        var toMap = Tool("→ на карту", OnToMap);
        var del = Tool("Удалить", OnDelete);
        actions.Children.Add(toMap);
        actions.Children.Add(del);
        _editor.Children.Add(actions);

        _status = new TextBlock { FontSize = 11.5, Foreground = Pal.B("#9c8b78"), TextWrapping = TextWrapping.Wrap };
        _editor.Children.Add(_status);

        Content = root;
        RefreshList();
        if (_all.Count > 0) _list.SelectedIndex = 0;
        else OnNew();
    }

    private void RefreshList()
    {
        var q = _q.Trim();
        var view = string.IsNullOrEmpty(q)
            ? _all
            : _all.Where(m => (m.Name + " " + m.Type + " " + m.Cr + " " + m.Attacks + " " + m.Features)
                .Contains(q, StringComparison.OrdinalIgnoreCase)).ToList();
        _list.ItemsSource = view.OrderBy(m => m.Name, StringComparer.CurrentCultureIgnoreCase).ToList();
    }

    private void LoadToForm(HomebrewMonster m)
    {
        _cur = m;
        _fName.Text = m.Name;
        _fSize.Text = m.Size;
        _fType.Text = m.Type;
        _fCr.Text = m.Cr;
        _fAc.Text = m.Ac.ToString();
        _fHp.Text = m.Hp.ToString();
        _fSpeed.Text = m.Speed;
        _fAttacks.Text = m.Attacks;
        _fFeatures.Text = m.Features;
        _fNotes.Text = m.Notes;
        _status.Text = "";
    }

    private void OnNew()
    {
        _cur = new HomebrewMonster { Name = "Новый монстр" };
        LoadToForm(_cur);
        _status.Text = "Новый монстр — заполните поля и нажмите «Сохранить».";
        _fName.Focus();
    }

    private void OnSave()
    {
        if (_cur == null) _cur = new HomebrewMonster();
        var name = (_fName.Text ?? "").Trim();
        if (string.IsNullOrWhiteSpace(name)) { _status.Text = "Нужно название монстра."; return; }

        _cur.Name = name;
        _cur.Size = (_fSize.Text ?? "").Trim();
        _cur.Type = (_fType.Text ?? "").Trim();
        _cur.Cr = (_fCr.Text ?? "").Trim();
        _cur.Ac = ParseInt(_fAc.Text, 12);
        _cur.Hp = Math.Max(1, ParseInt(_fHp.Text, 10));
        _cur.Speed = (_fSpeed.Text ?? "").Trim();
        _cur.Attacks = _fAttacks.Text ?? "";
        _cur.Features = _fFeatures.Text ?? "";
        _cur.Notes = _fNotes.Text ?? "";

        var existing = _all.FirstOrDefault(m => m.Id == _cur.Id);
        if (existing == null) _all.Add(_cur);
        else
        {
            existing.Name = _cur.Name; existing.Size = _cur.Size; existing.Type = _cur.Type;
            existing.Cr = _cur.Cr; existing.Ac = _cur.Ac; existing.Hp = _cur.Hp; existing.Speed = _cur.Speed;
            existing.Attacks = _cur.Attacks; existing.Features = _cur.Features; existing.Notes = _cur.Notes;
        }
        HomebrewBestiaryStore.Save(_all);
        RefreshList();
        _status.Text = "Сохранено.";
    }

    private void OnDelete()
    {
        if (_cur == null) return;
        _all.RemoveAll(m => m.Id == _cur.Id);
        HomebrewBestiaryStore.Save(_all);
        _cur = null;
        RefreshList();
        _status.Text = "Удалено.";
        if (_all.Count > 0) _list.SelectedIndex = 0;
        else OnNew();
    }

    private void OnToMap()
    {
        if (_cur == null) return;
        if (string.IsNullOrWhiteSpace(_cur.Name)) { _status.Text = "Сначала сохраните монстра."; return; }
        ToMap?.Invoke(_cur);
    }

    private static int ParseInt(string? s, int fallback) =>
        int.TryParse((s ?? "").Trim(), out var v) ? v : fallback;

    private static TextBlock Label(string text) => new()
    {
        Text = text.ToUpperInvariant(), FontSize = 9.5, LetterSpacing = 0.6,
        Foreground = Pal.B("#8d7a66"),
    };

    private static TextBox Field(string watermark, double height = 0) => new()
    {
        Watermark = watermark,
        Background = Pal.B("#1c1714"),
        Foreground = Pal.B("#efe3d2"),
        BorderBrush = Pal.B("#2a211a"),
        CornerRadius = new CornerRadius(9),
        Padding = new Thickness(10, 8),
        MinHeight = height,
        Height = height > 0 ? height : double.NaN,
        AcceptsReturn = height > 0,
        TextWrapping = height > 0 ? TextWrapping.Wrap : TextWrapping.NoWrap,
    };

    private static void AddCell(Grid grid, string label, Control field, int row, int col, int span = 1)
    {
        var sp = new StackPanel { Spacing = 3, Margin = new Thickness(0, 0, 10, 8) };
        sp.Children.Add(Label(label));
        sp.Children.Add(field);
        Grid.SetRow(sp, row);
        Grid.SetColumn(sp, col);
        Grid.SetColumnSpan(sp, span);
        grid.Children.Add(sp);
    }

    private static Button Tool(string text, Action handler)
    {
        var b = new Button
        {
            Content = text, FontSize = 12.5, Padding = new Thickness(12, 7),
            CornerRadius = new CornerRadius(9),
            Background = Pal.B("#1c1714"), BorderBrush = Pal.B("#2a211a"),
            BorderThickness = new Thickness(1), Foreground = Pal.B("#d8c8b2"),
        };
        b.Click += (_, _) => handler();
        return b;
    }

    private static Button Gold(string text, Action handler)
    {
        var b = new Button
        {
            Content = text, FontSize = 12.5, Padding = new Thickness(14, 8),
            CornerRadius = new CornerRadius(9), FontWeight = FontWeight.SemiBold,
            Background = Pal.B("#d99b4a"), Foreground = Pal.B("#1a120c"),
        };
        b.Click += (_, _) => handler();
        return b;
    }
}
