using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Controls.Templates;
using Avalonia.Interactivity;
using Avalonia.Layout;
using Avalonia.Media;

namespace EmberKeeper;

public partial class LibraryView : UserControl
{
    private static readonly (string Key, string Title)[] Cats =
    {
        ("classes", "Классы"),
        ("races", "Виды"),
        ("backgrounds", "Предыстории"),
        ("feats", "Черты"),
        ("spells", "Заклинания"),
        ("items", "Предметы"),
        ("bestiary", "Бестиарий"),
    };

    private string _edition = "2014";
    private int _cat = 4;
    private string _q = "";
    private Dictionary<string, int> _counts = new();
    private List<LibEntry> _all = new();
    private List<LibEntry> _view = new();
    private readonly List<Button> _chips = new();

    private string _fLevel = "все", _fSchool = "все", _fClass = "все", _fRarity = "все", _fType = "все", _fCr = "все", _fMtype = "все";

    // состояние статьи
    private LibEntry? _cur;
    private string _tab = "main";
    private int? _sub;

    public Action<string, string, string, string>? AddToMap;
    public Action<string?>? OpenCondition;
    public Action<string, string, int>? CreateHero;

    public LibraryView()
    {
        InitializeComponent();
        DataStore.Dir = System.IO.Path.Combine(AppContext.BaseDirectory, "data");
        _counts = DataStore.LoadCounts();
        var libTest = Environment.GetEnvironmentVariable("EMBERKEEPER_LIB_TEST");
        if (!string.IsNullOrEmpty(libTest)) _cat = 0;
        BuildChips();
        Reload();
        if (libTest == "subs") { _tab = "subs"; RenderDetail(); }
        else if (libTest == "sub") { _sub = 0; _tab = "features"; RenderDetail(); }
        else if (libTest != null && libTest.StartsWith("class:"))
        {
            var parts = libTest.Split(':');
            if (parts.Length >= 3)
            {
                _edition = parts[1];
                Ed2014.Classes.Set("on", _edition == "2014");
                Ed2024.Classes.Set("on", _edition == "2024");
                Reload();
                int ci = _view.FindIndex(e => e.N == parts[2]);
                if (ci >= 0) LibList.SelectedIndex = ci;
                _tab = parts.Length > 3 ? string.Join(":", parts.Skip(3)) : "features";
                RenderDetail();
                if (_tab.EndsWith(":end", StringComparison.Ordinal) || parts.Length > 4 && parts[^1] == "end")
                {
                    Avalonia.Threading.Dispatcher.UIThread.Post(() =>
                        DetailScroll.Offset = new Avalonia.Vector(0, DetailScroll.Extent.Height),
                        Avalonia.Threading.DispatcherPriority.Background);
                }
            }
        }
        else if (libTest == "druid2024")
        {
            _edition = "2024";
            Ed2014.Classes.Set("on", false);
            Ed2024.Classes.Set("on", true);
            Reload();
            int di = _view.FindIndex(e => e.N == "Друид");
            if (di >= 0) LibList.SelectedIndex = di;
            _sub = 0;
            _tab = "features";
            RenderDetail();
        }
        else if (libTest == "table") { _tab = "table"; RenderDetail(); }

        var testArticle = Environment.GetEnvironmentVariable("EMBERKEEPER_TEST_ARTICLE");
        if (!string.IsNullOrEmpty(testArticle))
        {
            var parts = testArticle.Split(':', 3);
            if (parts.Length == 3)
            {
                OpenEntry(parts[1], parts[2], parts[0]);
                if (Environment.GetEnvironmentVariable("EMBERKEEPER_TEST_SCROLL") == "1")
                    Avalonia.Threading.Dispatcher.UIThread.Post(() =>
                    {
                        try { DetailScroll.Offset = new Avalonia.Vector(0, DetailScroll.Extent.Height); }
                        catch { }
                    }, Avalonia.Threading.DispatcherPriority.Background);
            }
        }
    }

    public void OpenBestiary(string search)
    {
        _edition = "2014";
        _cat = 6;
        _q = search;
        SearchBox.Text = search;
        Reload();
        Ed2014.Classes.Set("on", true);
        Ed2024.Classes.Set("on", false);
    }

    /// <summary>Открыть статью по категории/названию (для ссылок в тексте).</summary>
    public void OpenEntry(string cat, string name, string edition = "2014")
    {
        if (cat == "codex") { OpenCondition?.Invoke(name); return; }
        int idx = Array.FindIndex(Cats, c => c.Key == cat);
        if (idx < 0) return;
        _edition = edition == "2024" ? "2024" : "2014";
        Ed2014.Classes.Set("on", _edition == "2014");
        Ed2024.Classes.Set("on", _edition == "2024");
        _cat = idx;
        _q = "";
        if (SearchBox != null) SearchBox.Text = "";
        _tab = "main";
        Reload();
        int fi = _view.FindIndex(e => string.Equals(e.N, name, StringComparison.OrdinalIgnoreCase));
        if (fi < 0) fi = _view.FindIndex(e => e.N.StartsWith(name, StringComparison.OrdinalIgnoreCase));
        if (fi >= 0)
        {
            Avalonia.Threading.Dispatcher.UIThread.Post(() =>
            {
                try
                {
                    LibList.SelectedIndex = fi;
                    RenderDetail();
                    DetailScroll.Offset = new Avalonia.Vector(0, 0);
                }
                catch { }
            }, Avalonia.Threading.DispatcherPriority.Background);
        }
    }

    public void SearchIn(string edition, string cat, string query)
    {
        _edition = edition == "2024" ? "2024" : "2014";
        Ed2014.Classes.Set("on", _edition == "2014");
        Ed2024.Classes.Set("on", _edition == "2024");

        int idx = Array.FindIndex(Cats, c => c.Key == cat);
        if (idx >= 0) _cat = idx;

        SearchBox.Text = query;
        _q = query;
        Reload();
    }

    /* ==================== список ==================== */

    private void BuildChips()
    {
        Chips.Children.Clear();
        _chips.Clear();
        for (int i = 0; i < Cats.Length; i++)
        {
            int idx = i;
            var b = new Button { Classes = { "chip" } };
            b.Click += (_, _) => { _cat = idx; Reload(); };
            _chips.Add(b);
            Chips.Children.Add(b);
        }
        UpdateChips();
    }

    private void UpdateChips()
    {
        for (int i = 0; i < _chips.Count; i++)
        {
            var (key, title) = Cats[i];
            _counts.TryGetValue($"{_edition}-{key}", out int cnt);
            _chips[i].Content = cnt > 0 ? $"{title}  {cnt}" : title;
            _chips[i].Classes.Set("on", i == _cat);
        }
    }

    private void Reload()
    {
        _all = DataStore.Load(_edition, Cats[_cat].Key);
        if (Cats[_cat].Key == "bestiary")
        {
            foreach (var pm in PersonalBestiary.Load())
            {
                _all.Add(new LibEntry
                {
                    N = pm.Name,
                    H = pm.Notes,
                    Src = "Личный бестиарий",
                    Cr = pm.Cr,
                    Typ = pm.Type,
                });
            }
        }
        _fLevel = _fSchool = _fClass = _fRarity = _fType = _fCr = _fMtype = "все";
        UpdateChips();
        BuildFilters();
        ApplyFilter();
        StatusText.Text = $"{_edition} · {Cats[_cat].Title} · {_all.Count} записей";
    }

    private void ApplyFilter()
    {
        IEnumerable<LibEntry> q = _all;
        var s = _q.Trim().ToLowerInvariant();
        if (s.Length > 0)
            q = q.Where(x => $"{x.N} {x.E} {x.S} {x.H}".ToLowerInvariant().Contains(s));

        if (_cat == 4)
        {
            if (_fLevel != "все")
            {
                int lv = _fLevel == "Заговор" ? 0 : int.Parse(_fLevel.Split(' ')[0], CultureInfo.InvariantCulture);
                q = q.Where(x => (x.Lvl ?? -99) == lv);
            }
            if (_fSchool != "все") q = q.Where(x => x.Sch == _fSchool);
            if (_fClass != "все") q = q.Where(x => x.Cls.Contains(_fClass));
        }
        else if (_cat == 5)
        {
            if (_fRarity != "все") q = q.Where(x => x.Rar == _fRarity);
            if (_fType != "все") q = q.Where(x => x.Typ == _fType);
        }
        else if (_cat == 6)
        {
            if (_fCr != "все") q = q.Where(x => x.Cr == _fCr);
            if (_fMtype != "все") q = q.Where(x => x.Mt == _fMtype);
        }

        _view = q.Take(1500).ToList();
        CountText.Text = $"{_view.Count} / {_all.Count}";

        LibList.ItemsSource = _view;
        LibList.ItemTemplate = new FuncDataTemplate<LibEntry>((e, _) => Row(e), true);
        if (_view.Count > 0) LibList.SelectedIndex = 0;
        else { _cur = null; RenderDetail(); }
    }

    private Control Row(LibEntry e)
    {
        var name = new TextBlock { Text = e.N, FontWeight = FontWeight.SemiBold, FontSize = 14, Foreground = Pal.B("#f6e7cf"), TextWrapping = TextWrapping.Wrap };
        var subText = e.S == "" ? e.E : e.S;
        var sub = new TextBlock { Text = subText, FontSize = 11.5, Foreground = Pal.B("#9c8b78"), Margin = new Thickness(0, 3, 0, 0), TextWrapping = TextWrapping.Wrap };
        var left = new StackPanel();
        left.Children.Add(name);
        if (!string.IsNullOrWhiteSpace(subText)) left.Children.Add(sub);

        var badges = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6, VerticalAlignment = VerticalAlignment.Center };
        if (!string.IsNullOrEmpty(e.LevelText))
            badges.Children.Add(Badge(e.LevelText, "#d99b4a"));
        if (e.Subs is { Count: > 0 })
            badges.Children.Add(Badge(e.Subs.Count + " подкл.", "#9c8b78"));

        var grid = new Grid { ColumnDefinitions = new ColumnDefinitions("*,Auto"), Margin = new Thickness(10, 9) };
        grid.Children.Add(left);
        Grid.SetColumn(badges, 1);
        grid.Children.Add(badges);
        return grid;
    }

    private static Border Badge(string text, string hex) => new()
    {
        Background = Pal.B("#3a2d24"),
        BorderBrush = Pal.B("#4a3728"),
        BorderThickness = new Thickness(1),
        CornerRadius = new CornerRadius(9),
        Padding = new Thickness(8, 3),
        Child = new TextBlock { Text = text, FontSize = 10.5, Foreground = Pal.B(hex) },
    };

    /* ==================== фильтры ==================== */

    private void BuildFilters()
    {
        Filters.Children.Clear();
        if (_cat == 4)
        {
            AddFilter("Уровень", _all.Select(x => x.Lvl == null ? "" : (x.Lvl == 0 ? "Заговор" : $"{x.Lvl} ур.")), v => _fLevel = v, 104);
            AddFilter("Школа", _all.Select(x => x.Sch), v => _fSchool = v, 126);
            AddFilter("Класс", _all.SelectMany(x => x.Cls), v => _fClass = v, 126);
        }
        else if (_cat == 5)
        {
            AddFilter("Редкость", _all.Select(x => x.Rar), v => _fRarity = v, 120);
            AddFilter("Тип", _all.Select(x => x.Typ), v => _fType = v, 120);
        }
        else if (_cat == 6)
        {
            AddFilter("Опасность", _all.Select(x => x.Cr), v => _fCr = v, 100);
            AddFilter("Тип", _all.Select(x => x.Mt), v => _fMtype = v, 120);
        }
    }

    private void AddFilter(string title, IEnumerable<string> values, Action<string> set, double width)
    {
        var opts = new List<string> { "все" };
        opts.AddRange(values.Where(v => !string.IsNullOrWhiteSpace(v)).Distinct().OrderBy(v => v, StringComparer.CurrentCulture));
        if (opts.Count < 3) return;

        var combo = new ComboBox { Width = width, ItemsSource = opts, SelectedIndex = 0 };
        combo.SelectionChanged += (_, _) =>
        {
            if (combo.SelectedItem is string s) { set(s); ApplyFilter(); }
        };

        var stack = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8, Margin = new Thickness(0, 0, 14, 6) };
        stack.Children.Add(new TextBlock { Text = title, Foreground = Pal.B("#9c8b78"), FontSize = 12, VerticalAlignment = VerticalAlignment.Center });
        stack.Children.Add(combo);
        Filters.Children.Add(stack);
    }

    private void OnEdition(object? sender, RoutedEventArgs e)
    {
        if (sender is Button b && b.Tag is string ed)
        {
            _edition = ed;
            Ed2014.Classes.Set("on", ed == "2014");
            Ed2024.Classes.Set("on", ed == "2024");
            Reload();
        }
    }

    private void OnSearch(object? sender, TextChangedEventArgs e)
    {
        _q = SearchBox.Text ?? "";
        ApplyFilter();
    }

    private void OnSelect(object? sender, SelectionChangedEventArgs e)
    {
        _cur = LibList.SelectedItem as LibEntry;
        _tab = "main";
        _sub = null;
        RenderDetail();
    }

    /* ==================== статья ==================== */

    private void RenderDetail()
    {
        DetailHost.Children.Clear();
        if (_cur == null) return;
        var x = _cur;
        if (_cat == 0) { RenderClass(x); return; }

        // заголовок
        var titles = new StackPanel { Spacing = 2 };
        titles.Children.Add(new TextBlock
        {
            Text = x.N,
            FontFamily = new FontFamily(Fonts.Heading),
            FontSize = 30,
            FontWeight = FontWeight.Bold,
            Foreground = Pal.B("#f6e7cf"),
            TextWrapping = TextWrapping.Wrap,
        });
        if (!string.IsNullOrWhiteSpace(x.E))
            titles.Children.Add(new TextBlock { Text = x.E, FontStyle = FontStyle.Italic, FontSize = 13, Foreground = Pal.B("#9c8b78") });

        var headRow = new Grid { ColumnDefinitions = new ColumnDefinitions("Auto,*,Auto") };
        headRow.Children.Add(new Border { Width = 3, CornerRadius = new CornerRadius(2), Background = Pal.B("#d99b4a"), Margin = new Thickness(0, 3, 12, 3) });
        Grid.SetColumn(titles, 1);
        headRow.Children.Add(titles);

        var copyBtn = new Button
        {
            Content = "Копировать",
            Classes = { "chip" },
            Padding = new Thickness(12, 6),
            FontSize = 12,
            VerticalAlignment = VerticalAlignment.Top,
        };
        copyBtn.Click += async (_, _) =>
        {
            var clip = TopLevel.GetTopLevel(this)?.Clipboard;
            if (clip != null) await clip.SetTextAsync(x.N + "\n\n" + x.H);
        };
        var topActions = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6, VerticalAlignment = VerticalAlignment.Top };
        if (_cat == 6)
        {
            var mapBtn = new Button
            {
                Content = "→ на карту", Classes = { "chip" }, Padding = new Thickness(12, 6), FontSize = 12,
            };
            var nn = x.N; var ccr = x.Cr; var mmt = x.Mt;
            mapBtn.Click += (_, _) => AddToMap?.Invoke(nn, ccr, mmt, _edition);
            topActions.Children.Add(mapBtn);
        }
        topActions.Children.Add(copyBtn);
        Grid.SetColumn(topActions, 2);
        headRow.Children.Add(topActions);
        DetailHost.Children.Add(headRow);

        // бейджи: редакция, категория, источник
        var meta = new WrapPanel { Orientation = Orientation.Horizontal };
        meta.Children.Add(Badge(_edition, "#d99b4a"));
        meta.Children.Add(Spacer());
        meta.Children.Add(Badge(Cats[_cat].Title, "#b7a794"));
        if (_cat == 4 && x.Lvl != null) { meta.Children.Add(Spacer()); meta.Children.Add(Badge(x.LevelText, "#6d9fe0")); }
        if (_cat == 4 && !string.IsNullOrWhiteSpace(x.Sch)) { meta.Children.Add(Spacer()); meta.Children.Add(Badge(Cap(x.Sch), "#8d9ee0")); }
        if (_cat == 4)
            foreach (var cls in x.Cls.Where(c => !string.IsNullOrWhiteSpace(c)))
            { meta.Children.Add(Spacer()); meta.Children.Add(Badge(cls, "#b7a794")); }
        if (!string.IsNullOrWhiteSpace(x.Typ)) { meta.Children.Add(Spacer()); meta.Children.Add(Badge(Cap(x.Typ), "#a0a0a0")); }
        if (!string.IsNullOrWhiteSpace(x.Rar)) { meta.Children.Add(Spacer()); meta.Children.Add(Badge(Cap(x.Rar), RarityHex(x.Rar))); }
        var priceLine = x.P.FirstOrDefault(p => p.StartsWith("Рекомендованная стоимость", StringComparison.OrdinalIgnoreCase)
                                              || p.StartsWith("Стоимость", StringComparison.OrdinalIgnoreCase));
        if (!string.IsNullOrWhiteSpace(priceLine))
        {
            var pi = priceLine.IndexOf(':');
            var priceVal = pi > 0 ? priceLine[(pi + 1)..].Trim() : priceLine;
            meta.Children.Add(Spacer());
            meta.Children.Add(Badge(priceVal, "#d9c07a"));
        }
        if (!string.IsNullOrWhiteSpace(x.Cr)) { meta.Children.Add(Spacer()); meta.Children.Add(Badge("ОП " + x.Cr, "#c98a6a")); }
        if (!string.IsNullOrWhiteSpace(x.Mt)) { meta.Children.Add(Spacer()); meta.Children.Add(Badge(x.Mt, "#8fae94")); }
        foreach (var prm in x.P.Where(p => p.StartsWith("Источник", StringComparison.OrdinalIgnoreCase)))
        {
            meta.Children.Add(Spacer());
            meta.Children.Add(new TextBlock { Text = prm, FontSize = 11.5, Foreground = Pal.B("#8d7a66"), VerticalAlignment = VerticalAlignment.Center });
        }
        DetailHost.Children.Add(meta);

        // вкладки
        var tabs = new List<(string Key, string Title)>();
        tabs.Add(("main", "Описание"));
        if (x.Subs is { Count: > 0 }) tabs.Add(("subs", $"Подклассы ({x.Subs.Count})"));
        if (x.Tb is { Count: > 0 }) tabs.Add(("table", "Таблица"));

        if (tabs.Count > 1)
        {
            var tabRow = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 12, 0, 2) };
            foreach (var (key, title) in tabs)
            {
                var b = new Button { Content = title, Classes = { "tab" } };
                b.Classes.Set("on", _tab == key);
                b.Click += (_, _) => { _tab = key; RenderDetail(); };
                tabRow.Children.Add(b);
            }
            DetailHost.Children.Add(new Border
            {
                BorderBrush = Pal.B("#2a211a"),
                BorderThickness = new Thickness(0, 0, 0, 1),
                Margin = new Thickness(0, 0, 0, 6),
                Child = tabRow,
            });
        }

        if (_tab == "table" && x.Tb is { Count: > 0 }) { DetailHost.Children.Add(DataTable(x.Tb)); return; }
        if (_tab == "subs" && x.Subs is { Count: > 0 }) { RenderSubclasses(x); return; }

        // параметры таблицей
        var prms = x.P.Where(p => !p.StartsWith("Источник", StringComparison.OrdinalIgnoreCase)).ToList();
        if (_cat != 6 && prms.Count > 0) DetailHost.Children.Add(ParamTable(prms));

        if (_cat == 6)
        {
            RenderMonster(x);
        }
        else
        {
            if (!string.IsNullOrWhiteSpace(x.H))
            {
                if (_cat == 4) DetailHost.Children.Add(SectionTitle("Описание"));
                foreach (var paragraph in SplitParagraphs(x.H))
                {
                    if (_cat == 4 && (paragraph.StartsWith("Используя ячейку", StringComparison.OrdinalIgnoreCase)
                        || paragraph.Contains("большего уровня", StringComparison.OrdinalIgnoreCase)))
                        DetailHost.Children.Add(Callout("На более высоком уровне", paragraph));
                    else
                        DetailHost.Children.Add(ParagraphBlock(paragraph));
                }
            }
            if (x.Tb is { Count: > 0 } && !string.IsNullOrWhiteSpace(x.H))
            {
                DetailHost.Children.Add(SectionTitle("Таблица"));
                DetailHost.Children.Add(DataTable(x.Tb));
            }
        }

        // остальные данные — показать таблицу сразу, если она есть и текст пустой
        if (string.IsNullOrWhiteSpace(x.H) && x.Tb is { Count: > 0 })
            DetailHost.Children.Add(DataTable(x.Tb));

        if (_cat == 6)
        {
            DetailHost.Children.Add(new Border { Height = 120 });

            var btn = new Button
            {
                Content = "→ на карту",
                Background = Pal.B("#4a3728"),
                Foreground = Pal.B("#f0c27b"),
                BorderBrush = Pal.B("#4a3728"),
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(16, 9),
                FontWeight = FontWeight.SemiBold,
                Margin = new Thickness(0, 16, 0, 0),
                HorizontalAlignment = HorizontalAlignment.Left,
            };
            var n = x.N; var cr = x.Cr; var mt = x.Mt;
            btn.Click += (_, _) => AddToMap?.Invoke(n, cr, mt, _edition);
            DetailHost.Children.Add(btn);
        }
    }

    /* ==================== класс: подклассы, умения, персонаж ==================== */

    private void RenderClass(LibEntry x)
    {
        // заголовок + кнопки
        var titles = new StackPanel { Spacing = 2 };
        titles.Children.Add(new TextBlock
        {
            Text = x.N,
            FontFamily = new FontFamily(Fonts.Heading),
            FontSize = 30,
            FontWeight = FontWeight.Bold,
            Foreground = Pal.B("#f6e7cf"),
            TextWrapping = TextWrapping.Wrap,
        });
        if (!string.IsNullOrWhiteSpace(x.E))
            titles.Children.Add(new TextBlock { Text = x.E, FontStyle = FontStyle.Italic, FontSize = 13, Foreground = Pal.B("#9c8b78") });

        var headRow = new Grid { ColumnDefinitions = new ColumnDefinitions("Auto,*,Auto") };
        headRow.Children.Add(new Border { Width = 3, CornerRadius = new CornerRadius(2), Background = Pal.B("#d99b4a"), Margin = new Thickness(0, 3, 12, 3) });
        Grid.SetColumn(titles, 1);
        headRow.Children.Add(titles);

        var actions = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8, VerticalAlignment = VerticalAlignment.Top };
        var createBtn = new Button
        {
            Content = "Создать персонажа",
            Background = Pal.B("#cf9245"),
            Foreground = Pal.B("#241505"),
            BorderBrush = Pal.B("#e0b072"),
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(9),
            Padding = new Thickness(14, 8),
            FontWeight = FontWeight.SemiBold,
            FontSize = 12.5,
        };
        var newSub = _sub != null && x.Subs != null && _sub < x.Subs.Count ? x.Subs[_sub.Value].N : "";
        var klassName = x.N;
        createBtn.Click += (_, _) => CreateHero?.Invoke(klassName, newSub, ClassInfo.HitDie(x, _edition));
        actions.Children.Add(createBtn);

        var copyBtn = new Button { Content = "Копировать", Classes = { "chip" }, Padding = new Thickness(12, 6), FontSize = 12 };
        copyBtn.Click += async (_, _) =>
        {
            var clip = TopLevel.GetTopLevel(this)?.Clipboard;
            if (clip != null) await clip.SetTextAsync(x.N + Environment.NewLine + Environment.NewLine + x.H);
        };
        actions.Children.Add(copyBtn);
        Grid.SetColumn(actions, 2);
        headRow.Children.Add(actions);
        DetailHost.Children.Add(headRow);

        var meta = new WrapPanel { Orientation = Orientation.Horizontal };
        meta.Children.Add(Badge(_edition, "#d99b4a"));
        meta.Children.Add(Spacer());
        meta.Children.Add(Badge("Классы", "#b7a794"));
        if (x.Subs is { Count: > 0 }) { meta.Children.Add(Spacer()); meta.Children.Add(Badge(x.Subs.Count + " подклассов", "#b58fc9")); }
        DetailHost.Children.Add(meta);

        // инфо-таблица класса
        var basics = ClassInfo.Basics(x, _edition);
        if (basics.Count > 0)
            DetailHost.Children.Add(ParamTable(basics.Select(b => b.Label + ": " + b.Value).ToList()));

        // выбор подкласса сверху
        var subs = x.Subs ?? new List<LibSub>();
        if (subs.Count > 0)
        {
            DetailHost.Children.Add(new TextBlock
            {
                Text = "ПОДКЛАСС",
                FontSize = 9.5,
                LetterSpacing = 0.8,
                Foreground = Pal.B("#8d7a66"),
                Margin = new Thickness(0, 8, 0, 0),
            });
            var wrap = new WrapPanel { Orientation = Orientation.Horizontal };
            wrap.Children.Add(SubChip("Не выбран", _sub == null, () => { _sub = null; RenderDetail(); }));
            for (int i = 0; i < subs.Count; i++)
            {
                int idx = i;
                wrap.Children.Add(SubChip(subs[i].N, _sub == idx, () => { _sub = idx; RenderDetail(); }));
            }
            DetailHost.Children.Add(wrap);
        }

        // вкладки
        var extras = ClassExtras.For(x, _edition);
        var tabs = new List<(string Key, string Title)>
        {
            ("features", "Умения"),
            ("desc", "Описание"),
        };
        for (int i = 0; i < extras.Count; i++) tabs.Add(("extra:" + i, extras[i].Tab));
        if (x.Tb is { Count: > 0 }) tabs.Add(("table", "Таблица"));

        var tabRow = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 10, 0, 2) };
        foreach (var (key, title) in tabs)
        {
            var b = new Button { Content = title, Classes = { "tab" } };
            b.Classes.Set("on", _tab == key || (_tab == "main" && key == "features"));
            b.Click += (_, _) => { _tab = key; RenderDetail(); };
            tabRow.Children.Add(b);
        }
        DetailHost.Children.Add(new Border
        {
            BorderBrush = Pal.B("#2a211a"),
            BorderThickness = new Thickness(0, 0, 0, 1),
            Margin = new Thickness(0, 0, 0, 6),
            Child = tabRow,
        });

        if (_tab.StartsWith("extra:", StringComparison.Ordinal))
        {
            int ei = int.Parse(_tab.Substring(6));
            if (ei >= 0 && ei < extras.Count) { RenderExtra(extras[ei]); return; }
        }

        if (_tab == "table" && x.Tb is { Count: > 0 }) { DetailHost.Children.Add(DataTable(x.Tb)); return; }
        if (_tab == "desc")
        {
            foreach (var paragraph in SplitParagraphs(ClassInfo.ClassText(x)))
                DetailHost.Children.Add(ParagraphBlock(paragraph));
            return;
        }

        // УМЕНИЯ: класс + подкласс, по уровням
        LibSub? subSel = null;
        if (_sub != null && _sub < subs.Count) subSel = subs[_sub.Value];

        var all = ClassInfo.AllFeatures(x, subSel);
        DetailHost.Children.Add(SectionTitle("Умения"));
        if (all.Count == 0)
        {
            DetailHost.Children.Add(new TextBlock
            {
                Text = "В данных об этом классе нет разобранных умений.",
                FontSize = 13,
                Foreground = Pal.B("#8d7a66"),
                Margin = new Thickness(0, 4, 0, 0),
            });
            return;
        }

        foreach (var (level, title, body, isSub) in all)
        {
            if (isSub && string.IsNullOrEmpty(title))
                DetailHost.Children.Add(SubPlaceholder(level));
            else
                DetailHost.Children.Add(FeatureRow(level, title, body, isSub));
        }
        DetailHost.Children.Add(new Border { Height = 160 });
    }

    /// <summary>Заглушка на месте умения подкласса, пока подкласс не выбран.</summary>
    private static Control SubPlaceholder(int level)
    {
        var sp = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 10 };
        sp.Children.Add(new Border
        {
            Background = Pal.B("#2a211a"),
            BorderBrush = Pal.B("#4a3728"),
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(8),
            Padding = new Thickness(7, 2),
            VerticalAlignment = VerticalAlignment.Center,
            Child = new TextBlock { Text = level + " ур.", FontSize = 10.5, Foreground = Pal.B("#d99b4a") },
        });
        sp.Children.Add(new TextBlock
        {
            Text = "Умение подкласса",
            FontSize = 13,
            FontStyle = FontStyle.Italic,
            Foreground = Pal.B("#8d7a66"),
            VerticalAlignment = VerticalAlignment.Center,
        });
        return new Border
        {
            BorderBrush = Pal.B("#241d18"),
            BorderThickness = new Thickness(0, 0, 0, 1),
            Padding = new Thickness(0, 8),
            Child = sp,
        };
    }

    /// <summary>Список опций класса: воззвания, боевые стили, метамагия и т.п.</summary>
    private void RenderExtra(ClassExtras.Section sec)
    {
        DetailHost.Children.Add(SectionTitle(sec.Tab));

        if (sec.Kind == "table")
        {
            var cols = sec.Columns.Count >= 2 ? sec.Columns : new List<string> { "", "" };
            var grid = new Grid();
            grid.ColumnDefinitions.Add(new ColumnDefinition(new GridLength(90)));
            grid.ColumnDefinitions.Add(new ColumnDefinition(GridLength.Star));

            int row = 0;
            for (int c = 0; c < 2; c++)
            {
                var head = new Border
                {
                    Background = Pal.B("#2a211a"),
                    BorderBrush = Pal.B("#2a211a"),
                    BorderThickness = new Thickness(0, 0, 1, 1),
                    Padding = new Thickness(10, 7),
                    Child = new TextBlock { Text = cols[c], FontSize = 11.5, FontWeight = FontWeight.Bold, Foreground = Pal.B("#f0c27b") },
                };
                Grid.SetRow(head, 0);
                Grid.SetColumn(head, c);
                grid.Children.Add(head);
            }
            row = 1;
            foreach (var it in sec.Items)
            {
                var dice = new Border
                {
                    Background = row % 2 == 0 ? Pal.B("#15110e") : Brushes.Transparent,
                    BorderBrush = Pal.B("#241d18"),
                    BorderThickness = new Thickness(0, 0, 1, 1),
                    Padding = new Thickness(10, 7),
                    Child = new TextBlock { Text = it.Name, FontSize = 12, Foreground = Pal.B("#d99b4a") },
                };
                Grid.SetRow(dice, row);
                Grid.SetColumn(dice, 0);
                grid.Children.Add(dice);

                var effect = new Border
                {
                    Background = row % 2 == 0 ? Pal.B("#15110e") : Brushes.Transparent,
                    BorderBrush = Pal.B("#241d18"),
                    BorderThickness = new Thickness(0, 0, 0, 1),
                    Padding = new Thickness(10, 7),
                    Child = new TextBlock { Text = it.Text, FontSize = 12.5, Foreground = Pal.B("#e9dccb"), TextWrapping = TextWrapping.Wrap },
                };
                Grid.SetRow(effect, row);
                Grid.SetColumn(effect, 1);
                grid.Children.Add(effect);
                row++;
            }
            for (int i = 0; i < row; i++) grid.RowDefinitions.Add(new RowDefinition(GridLength.Auto));

            DetailHost.Children.Add(new Border
            {
                Background = Pal.B("#1c1714"),
                BorderBrush = Pal.B("#2a211a"),
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(10),
                Margin = new Thickness(0, 10, 0, 0),
                ClipToBounds = true,
                Child = grid,
            });
            return;
        }
        for (int i = 0; i < sec.Items.Count; i++)
        {
            var it = sec.Items[i];
            var sp = new StackPanel { Spacing = 3 };
            sp.Children.Add(new TextBlock
            {
                Text = it.Name,
                FontSize = 14,
                FontWeight = FontWeight.SemiBold,
                Foreground = Pal.B("#f0c27b"),
                TextWrapping = TextWrapping.Wrap,
            });
            foreach (var paragraph in SplitParagraphs(it.Text))
                sp.Children.Add(new TextBlock
                {
                    Text = paragraph,
                    FontSize = 13,
                    LineHeight = 20,
                    Foreground = Pal.B("#c9b8a4"),
                    TextWrapping = TextWrapping.Wrap,
                });

            DetailHost.Children.Add(new Border
            {
                Background = i % 2 == 0 ? Brushes.Transparent : Pal.B("#15110e"),
                BorderBrush = Pal.B("#241d18"),
                BorderThickness = new Thickness(0, 0, 0, 1),
                Padding = new Thickness(0, 9),
                Child = sp,
            });
        }
    }

    private static Control SectionTitle(string text) => new TextBlock
    {
        Text = text,
        FontFamily = new FontFamily(Fonts.Heading),
        FontSize = 18,
        FontWeight = FontWeight.Bold,
        Foreground = Pal.B("#f0c27b"),
        Margin = new Thickness(0, 14, 0, 2),
    };

    private Control FeatureRow(int level, string title, string body, bool isSub = false)
    {
        var sp = new StackPanel { Spacing = 3 };
        var head = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8 };
        if (level > 0)
            head.Children.Add(new Border
            {
                Background = Pal.B("#2a211a"),
                BorderBrush = Pal.B("#4a3728"),
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(8),
                Padding = new Thickness(7, 2),
                Child = new TextBlock { Text = level + " ур.", FontSize = 10.5, Foreground = Pal.B("#d99b4a") },
            });
        head.Children.Add(new TextBlock
        {
            Text = title,
            FontSize = 13.5,
            FontWeight = FontWeight.SemiBold,
            Foreground = Pal.B(isSub ? "#e3b98a" : "#f6e7cf"),
            TextWrapping = TextWrapping.Wrap,
            VerticalAlignment = VerticalAlignment.Center,
        });
        sp.Children.Add(head);
        if (!string.IsNullOrWhiteSpace(body))
            foreach (var paragraph in SplitParagraphs(body))
            {
                var c = ParagraphBlock(paragraph);
                c.Margin = new Thickness(0, 2, 0, 0);
                if (c is TextBlock tb) { tb.FontSize = 13; tb.LineHeight = 20; tb.Foreground = Pal.B("#c9b8a4"); }
                sp.Children.Add(c);
            }

        return new Border
        {
            BorderBrush = Pal.B("#241d18"),
            BorderThickness = new Thickness(0, 0, 0, 1),
            Padding = new Thickness(0, 8),
            Child = sp,
        };
    }

    private void RenderSubclasses(LibEntry x)
    {
        var subs = x.Subs ?? new List<LibSub>();
        var wrap = new WrapPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 8, 0, 4) };
        var none = SubChip("Без подкласса", _sub == null, () => { _sub = null; RenderDetail(); });
        wrap.Children.Add(none);
        for (int i = 0; i < subs.Count; i++)
        {
            int idx = i;
            wrap.Children.Add(SubChip(subs[i].N, _sub == idx, () => { _sub = idx; RenderDetail(); }));
        }
        DetailHost.Children.Add(wrap);

        if (_sub == null)
        {
            DetailHost.Children.Add(new TextBlock
            {
                Text = "Выберите подкласс — покажу его умения и описание. Без выбора класс играется только с базовыми умениями.",
                FontSize = 13,
                Foreground = Pal.B("#8d7a66"),
                TextWrapping = TextWrapping.Wrap,
                Margin = new Thickness(0, 6, 0, 0),
            });
            return;
        }

        var sub = subs[_sub.Value];
        DetailHost.Children.Add(new TextBlock
        {
            Text = sub.N,
            FontFamily = new FontFamily(Fonts.Heading),
            FontSize = 22,
            FontWeight = FontWeight.Bold,
            Foreground = Pal.B("#f0c27b"),
            Margin = new Thickness(0, 10, 0, 4),
        });
        foreach (var paragraph in SplitParagraphs(sub.H))
            DetailHost.Children.Add(ParagraphBlock(paragraph));
    }

    private static Button SubChip(string text, bool on, Action click)
    {
        var b = new Button { Content = text, Classes = { "subchip" } };
        b.Classes.Set("on", on);
        b.Click += (_, _) => click();
        return b;
    }

    private static Border Spacer() => new() { Width = 8 };

    /// <summary>Таблица параметров (ключ — значение) в виде аккуратной таблицы.</summary>
    private static Control ParamTable(List<string> lines)
    {
        var rows = new StackPanel();
        bool alt = false;
        foreach (var line in lines)
        {
            int i = line.IndexOf(':');
            string k = i > 0 ? line[..i].Trim() : "";
            string v = i > 0 ? line[(i + 1)..].Trim() : line;

            var grid = new Grid { ColumnDefinitions = new ColumnDefinitions(k.Length > 0 ? "190,*" : "*") };
            if (k.Length > 0)
            {
                grid.Children.Add(new Border
                {
                    BorderBrush = Pal.B("#2a211a"),
                    BorderThickness = new Thickness(0, 0, 1, 0),
                    Padding = new Thickness(12, 9),
                    Child = new TextBlock { Text = k, Foreground = Pal.B("#9c8b78"), FontSize = 12.5, TextWrapping = TextWrapping.Wrap },
                });
                var val = new TextBlock { Text = v, Margin = new Thickness(12, 9), FontSize = 13.5, TextWrapping = TextWrapping.Wrap, Foreground = Pal.B("#efe3d2") };
                Grid.SetColumn(val, 1);
                grid.Children.Add(val);
            }
            else
            {
                grid.Children.Add(new TextBlock { Text = v, Margin = new Thickness(12, 9), FontSize = 13.5, TextWrapping = TextWrapping.Wrap, Foreground = Pal.B("#c9b8a4") });
            }

            rows.Children.Add(new Border
            {
                Background = alt ? Pal.B("#15110e") : Brushes.Transparent,
                BorderBrush = Pal.B("#2a211a"),
                BorderThickness = new Thickness(0, 0, 0, 1),
                Child = grid,
            });
            alt = !alt;
        }

        return new Border
        {
            Background = Pal.B("#1c1714"),
            BorderBrush = Pal.B("#2a211a"),
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(10),
            Margin = new Thickness(0, 8, 0, 0),
            ClipToBounds = true,
            Child = rows,
        };
    }

    /// <summary>Таблица из данных dnd.su: шапка (иногда двухуровневая) + строки, прокрутка по горизонтали.</summary>
    private static Control DataTable(List<List<string>> tb)
    {
        int cols = 0;
        foreach (var r in tb) cols = Math.Max(cols, r.Count);

        // убираем колонки, пустые во всех строках
        var keep = new List<int>();
        for (int c = 0; c < cols; c++)
            if (tb.Any(r => c < r.Count && !string.IsNullOrWhiteSpace(r[c]))) keep.Add(c);
        if (keep.Count == 0) return new TextBlock { Text = "Таблица пуста", Foreground = Pal.B("#8d7a66") };

        // шапка: одна строка, иногда две (вторая — подписи уровней: «1 2 3 …»)
        int headerRows = 1;
        if (tb.Count > 2)
        {
            var second = tb[1];
            bool shortCells = second.Where(c => !string.IsNullOrWhiteSpace(c)).All(c => c.Trim().Length <= 4);
            if (shortCells) headerRows = 2;
        }

        var grid = new Grid();
        foreach (var _ in keep) grid.ColumnDefinitions.Add(new ColumnDefinition(GridLength.Auto));

        // объединённая шапка
        for (int ci = 0; ci < keep.Count; ci++)
        {
            int c = keep[ci];
            var parts = new List<string>();
            for (int hr = 0; hr < headerRows && hr < tb.Count; hr++)
                if (c < tb[hr].Count && !string.IsNullOrWhiteSpace(tb[hr][c])) parts.Add(tb[hr][c].Trim());
            var head = new Border
            {
                Background = Pal.B("#2a211a"),
                BorderBrush = Pal.B("#2a211a"),
                BorderThickness = new Thickness(0, 0, 1, 1),
                Padding = new Thickness(10, 6),
                Child = new TextBlock
                {
                    Text = string.Join("\n", parts),
                    FontSize = 11,
                    FontWeight = FontWeight.Bold,
                    Foreground = Pal.B("#f0c27b"),
                    TextWrapping = TextWrapping.Wrap,
                    MaxWidth = 240,
                },
            };
            Grid.SetRow(head, 0);
            Grid.SetColumn(head, ci);
            grid.Children.Add(head);
        }

        int rowIndex = 1;
        for (int r = headerRows; r < tb.Count; r++)
        {
            var row = tb[r];
            for (int ci = 0; ci < keep.Count; ci++)
            {
                int c = keep[ci];
                string text = c < row.Count ? row[c] : "";
                var cell = new Border
                {
                    Background = rowIndex % 2 == 0 ? Pal.B("#15110e") : Brushes.Transparent,
                    BorderBrush = Pal.B("#2a211a"),
                    BorderThickness = new Thickness(0, 0, 1, 1),
                    Padding = new Thickness(10, 6),
                    MinWidth = 52,
                    Child = new TextBlock
                    {
                        Text = text,
                        FontSize = 12.5,
                        Foreground = Pal.B("#efe3d2"),
                        TextWrapping = TextWrapping.Wrap,
                        MaxWidth = 240,
                    },
                };
                Grid.SetRow(cell, rowIndex);
                Grid.SetColumn(cell, ci);
                grid.Children.Add(cell);
            }
            rowIndex++;
        }

        for (int i = 0; i < rowIndex; i++) grid.RowDefinitions.Add(new RowDefinition(GridLength.Auto));

        return new Border
        {
            Background = Pal.B("#1c1714"),
            BorderBrush = Pal.B("#2a211a"),
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(10),
            Margin = new Thickness(0, 10, 0, 0),
            Padding = new Thickness(1),
            Child = new ScrollViewer
            {
                HorizontalScrollBarVisibility = Avalonia.Controls.Primitives.ScrollBarVisibility.Auto,
                VerticalScrollBarVisibility = Avalonia.Controls.Primitives.ScrollBarVisibility.Disabled,
                Content = grid,
            },
        };
    }

    private static string Rx(string text, string pattern)
    {
        try
        {
            var m = System.Text.RegularExpressions.Regex.Match(text, pattern,
                System.Text.RegularExpressions.RegexOptions.IgnoreCase);
            return m.Success ? m.Groups[1].Value.Trim() : "";
        }
        catch { return ""; }
    }

    private static string StatValue(string text, string pattern)
    {
        try
        {
            var m = System.Text.RegularExpressions.Regex.Match(text, pattern,
                System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.Singleline);
            if (!m.Success) return "";
            return m.Groups.Count > 2 && m.Groups[2].Success && !string.IsNullOrWhiteSpace(m.Groups[2].Value)
                ? m.Groups[1].Value.Trim() + " " + m.Groups[2].Value.Trim()
                : m.Groups[1].Value.Trim();
        }
        catch { return ""; }
    }

    /// <summary>Лист монстра: характеристики, способности и блоки действий.</summary>
    private void RenderMonster(LibEntry x)
    {
        var h = (x.H ?? "").Replace("\r\n", "\n");
        var pLines = x.P ?? new List<string>();
        var lines = h.Split('\n');
        var statText = h + "\n" + string.Join("\n", pLines);

        // подзаголовок: размер/тип/мировоззрение
        string subtitle = "";
        foreach (var raw in lines)
        {
            var t = raw.Trim().TrimStart('•', ' ').Trim();
            if (t.Length < 8) continue;
            if (t.StartsWith("Класс Защиты", StringComparison.OrdinalIgnoreCase) ||
                t.StartsWith("Хиты", StringComparison.OrdinalIgnoreCase) ||
                t.StartsWith("Скорость", StringComparison.OrdinalIgnoreCase)) continue;
            if (System.Text.RegularExpressions.Regex.IsMatch(t,
                @"^(Крошечн|Маленьк|Средн|Больш|Огромн|Громадн)", System.Text.RegularExpressions.RegexOptions.IgnoreCase))
            { subtitle = t; break; }
        }

        if (string.IsNullOrWhiteSpace(subtitle) && !string.IsNullOrWhiteSpace(x.S))
            subtitle = x.S.Trim();
        subtitle = System.Text.RegularExpressions.Regex.Replace(subtitle, @"\s*\?\s*", " — ").Trim();

        if (!string.IsNullOrWhiteSpace(subtitle))
            DetailHost.Children.Add(new TextBlock
            {
                Text = subtitle, FontSize = 14, FontStyle = FontStyle.Italic,
                Foreground = Pal.B("#c9b8a4"), Margin = new Thickness(0, 4, 0, 8),
                TextWrapping = TextWrapping.Wrap,
            });

        // боевые характеристики карточками
        string ac = Rx(statText, @"Класс (?:Защиты|Доспеха)\s*:?\s*(\d+)");
        string init = StatValue(statText, @"Инициатива\s*([+\-−]?\d+)\s*(\([^)]*\))");
        string hp = StatValue(statText, @"Хиты\s*:?\s*(\d+)\s*(\([^)]*\))");
        string speed = Rx(statText, @"Скорость\s*:?\s*([^\n•]+)");
        if (string.IsNullOrWhiteSpace(hp)) hp = Rx(statText, @"Хиты\s*:?\s*(\d+)");
        if (string.IsNullOrWhiteSpace(init)) init = Rx(statText, @"Инициатива\s*([+\-−]?\d+)");

        var chips = new WrapPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 0, 0, 10) };
        void Chip(string label, string value)
        {
            if (string.IsNullOrWhiteSpace(value)) return;
            var sp = new StackPanel { Spacing = 1 };
            sp.Children.Add(new TextBlock { Text = label.ToUpperInvariant(), FontSize = 9.5, LetterSpacing = 0.6, Foreground = Pal.B("#8d7a66") });
            sp.Children.Add(new TextBlock { Text = value, FontSize = 14, FontWeight = FontWeight.SemiBold, Foreground = Pal.B("#efe3d2") });
            chips.Children.Add(new Border
            {
                Background = Pal.B("#1c1714"), BorderBrush = Pal.B("#2a211a"), BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(10), Padding = new Thickness(12, 8), Margin = new Thickness(0, 0, 8, 8),
                MinWidth = 92, Child = sp,
            });
        }
        Chip("Класс защиты", ac);
        Chip("Инициатива", init);
        Chip("Хиты", hp);
        Chip("Скорость", speed);
        Chip("Опасность", x.Cr);
        DetailHost.Children.Add(chips);

        // характеристики: СИЛ..ХАР (оценка / модификатор / спасбросок)
        var abil = System.Text.RegularExpressions.Regex.Matches(statText,
            @"(СИЛ|ЛОВ|ТЕЛ|ИНТ|МДР|ХАР)\s*(\d+)\s*([+\-−]?\d+)\s*([+\-−]?\d+)",
            System.Text.RegularExpressions.RegexOptions.IgnoreCase);
        var abil14 = System.Text.RegularExpressions.Regex.Match(statText,
            @"Сил\s*(\d+)\s*\(\s*([+\-−]?\d*)\s*\)\s*Лов\s*(\d+)\s*\(\s*([+\-−]?\d*)\s*\)\s*Тел\s*(\d+)\s*\(\s*([+\-−]?\d*)\s*\)\s*" +
            @"Инт\s*(\d+)\s*\(\s*([+\-−]?\d*)\s*\)\s*Мдр\s*(\d+)\s*\(\s*([+\-−]?\d*)\s*\)\s*Хар\s*(\d+)\s*\(\s*([+\-−]?\d*)\s*\)",
            System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.Singleline);
        if (abil.Count >= 6)
        {
            var grid = new Grid
            {
                ColumnDefinitions = new ColumnDefinitions("*,*,*,*,*,*"),
                Margin = new Thickness(0, 2, 0, 10),
            };
            for (int i = 0; i < 6; i++)
            {
                var m = abil[i];
                var cell = new StackPanel { Spacing = 2, HorizontalAlignment = HorizontalAlignment.Center };
                cell.Children.Add(new TextBlock { Text = m.Groups[1].Value.ToUpperInvariant(), FontSize = 10.5, LetterSpacing = 0.8, Foreground = Pal.B("#8d7a66"), HorizontalAlignment = HorizontalAlignment.Center });
                cell.Children.Add(new TextBlock { Text = m.Groups[2].Value, FontSize = 20, FontWeight = FontWeight.Bold, Foreground = Pal.B("#f6e7cf"), HorizontalAlignment = HorizontalAlignment.Center });
                cell.Children.Add(new TextBlock { Text = m.Groups[3].Value + " / " + m.Groups[4].Value, FontSize = 11, Foreground = Pal.B("#9c8b78"), HorizontalAlignment = HorizontalAlignment.Center });
                var b = new Border
                {
                    Background = Pal.B("#1c1714"), BorderBrush = Pal.B("#2a211a"), BorderThickness = new Thickness(1),
                    CornerRadius = new CornerRadius(10), Padding = new Thickness(8, 8), Margin = new Thickness(4),
                    Child = cell,
                };
                Grid.SetColumn(b, i);
                grid.Children.Add(b);
            }
            DetailHost.Children.Add(grid);
        }
        else if (abil14.Success)
        {
            string[] labels = { "СИЛ", "ЛОВ", "ТЕЛ", "ИНТ", "МДР", "ХАР" };
            var grid = new Grid { ColumnDefinitions = new ColumnDefinitions("*,*,*,*,*,*"), Margin = new Thickness(0, 2, 0, 10) };
            for (int i = 0; i < 6; i++)
            {
                var score = abil14.Groups[1 + i * 2].Value;
                var mod = abil14.Groups[2 + i * 2].Value;
                if (string.IsNullOrWhiteSpace(mod)) mod = "+0";
                var cell = new StackPanel { Spacing = 2, HorizontalAlignment = HorizontalAlignment.Center };
                cell.Children.Add(new TextBlock { Text = labels[i], FontSize = 10.5, LetterSpacing = 0.8, Foreground = Pal.B("#8d7a66"), HorizontalAlignment = HorizontalAlignment.Center });
                cell.Children.Add(new TextBlock { Text = score, FontSize = 20, FontWeight = FontWeight.Bold, Foreground = Pal.B("#f6e7cf"), HorizontalAlignment = HorizontalAlignment.Center });
                cell.Children.Add(new TextBlock { Text = mod, FontSize = 11, Foreground = Pal.B("#9c8b78"), HorizontalAlignment = HorizontalAlignment.Center });
                var b = new Border
                {
                    Background = Pal.B("#1c1714"), BorderBrush = Pal.B("#2a211a"), BorderThickness = new Thickness(1),
                    CornerRadius = new CornerRadius(10), Padding = new Thickness(8, 8), Margin = new Thickness(4),
                    Child = cell,
                };
                Grid.SetColumn(b, i);
                grid.Children.Add(b);
            }
            DetailHost.Children.Add(grid);
        }

        // строки сведений: навыки, чувства, языки, сопротивления...
        var info = new List<string>();
        foreach (var raw in lines)
        {
            var t = raw.Trim();
            if (!t.StartsWith("•", StringComparison.Ordinal) && !t.StartsWith("-", StringComparison.Ordinal)) continue;
            var body = t[1..].Trim();
            foreach (var key in new[] { "Спасброски", "Навыки", "Сопротивление", "Уязвимость", "Иммунитет",
                                        "Чувства", "Языки", "Среда обитания", "Сокровища", "Опасность" })
            {
                if (body.StartsWith(key, StringComparison.OrdinalIgnoreCase))
                {
                    var val = body[key.Length..].Trim();
                    if (!string.IsNullOrWhiteSpace(val)) info.Add(key + ": " + val);
                    break;
                }
            }
        }
        foreach (var line in pLines)
        {
            var t = (line ?? "").Trim();
            if (t.Length == 0) continue;
            if (t.StartsWith("Класс ", StringComparison.OrdinalIgnoreCase)) continue;
            if (t.StartsWith("Хиты", StringComparison.OrdinalIgnoreCase)) continue;
            if (t.StartsWith("Скорость", StringComparison.OrdinalIgnoreCase)) continue;
            if (t.StartsWith("+", StringComparison.Ordinal) || t.StartsWith("-", StringComparison.Ordinal)) continue; // мод. характеристики
            if (t.Contains(":") && (t.StartsWith("Спасброски", StringComparison.OrdinalIgnoreCase)
                || t.StartsWith("Навыки", StringComparison.OrdinalIgnoreCase)
                || t.StartsWith("Чувства", StringComparison.OrdinalIgnoreCase)
                || t.StartsWith("Языки", StringComparison.OrdinalIgnoreCase)
                || t.StartsWith("Сопротивл", StringComparison.OrdinalIgnoreCase)
                || t.StartsWith("Уязвим", StringComparison.OrdinalIgnoreCase)
                || t.StartsWith("Иммунитет", StringComparison.OrdinalIgnoreCase)
                || t.StartsWith("Сокровища", StringComparison.OrdinalIgnoreCase)))
                info.Add(t);
        }
        if (info.Count > 0) DetailHost.Children.Add(ParamTable(info));

        // блоки действий/реакций
        string[] sectionNames = { "Особенности", "Действия", "Бонусные действия", "Реакции", "Легендарные действия", "Логово" };
        int pos = 0;
        var sections = new List<(string Name, string Body)>();
        var order = new List<(int Pos, string Name)>();
        foreach (var name in sectionNames)
        {
            var idx = h.IndexOf("• " + name, StringComparison.OrdinalIgnoreCase);
            if (idx < 0) idx = h.IndexOf("\n" + name, StringComparison.OrdinalIgnoreCase);
            if (idx >= 0) order.Add((idx, name));
        }
        order.Sort((a, b) => a.Pos.CompareTo(b.Pos));
        for (int i = 0; i < order.Count; i++)
        {
            int start = order[i].Pos;
            int end = i + 1 < order.Count ? order[i + 1].Pos : h.Length;
            var body = h[start..end].Replace("• " + order[i].Name, "").Replace("\n" + order[i].Name, "").Trim();
            if (body.Length > 0) sections.Add((order[i].Name, body));
        }

        if (sections.Count == 0)
        {
            // нет структуры — обычный текст
            foreach (var paragraph in SplitParagraphs(h)) DetailHost.Children.Add(ParagraphBlock(paragraph));
        }
        else
        {
            foreach (var (name, body) in sections)
            {
                DetailHost.Children.Add(SectionTitle(name));
                foreach (var paragraph in SplitParagraphs(body))
                {
                    if (paragraph.StartsWith("•", StringComparison.Ordinal)) { DetailHost.Children.Add(ParagraphBlock(paragraph)); continue; }
                    var dot = paragraph.IndexOf('.');
                    if (dot > 0 && dot < 80)
                    {
                        var head = paragraph[..(dot + 1)];
                        var rest = paragraph[(dot + 1)..].Trim();
                        var sp = new StackPanel { Spacing = 3, Margin = new Thickness(0, 4, 0, 4) };
                        sp.Children.Add(new TextBlock { Text = head, FontSize = 14, FontWeight = FontWeight.Bold, Foreground = Pal.B("#f0c27b"), TextWrapping = TextWrapping.Wrap });
                        if (rest.Length > 0) sp.Children.Add(ParagraphBlock(rest));
                        DetailHost.Children.Add(sp);
                    }
                    else DetailHost.Children.Add(ParagraphBlock(paragraph));
                }
            }
        }
    }

    private static IEnumerable<string> SplitParagraphs(string text)
    {
        var parts = text.Replace("\r\n", "\n").Split('\n');
        var buffer = "";
        foreach (var raw in parts)
        {
            var line = raw.TrimEnd();
            if (string.IsNullOrWhiteSpace(line))
            {
                if (buffer.Length > 0) { yield return buffer.Trim(); buffer = ""; }
                continue;
            }
            buffer += (buffer.Length > 0 ? " " : "") + line.Trim();
        }
        if (buffer.Length > 0) yield return buffer.Trim();
    }

    private Control ParagraphBlock(string text)
    {
        bool bullet = text.StartsWith("•", StringComparison.Ordinal) || text.StartsWith("-", StringComparison.Ordinal);
        var color = Pal.B(bullet ? "#c9b8a4" : "#e9dccb");
        var margin = new Thickness(bullet ? 16 : 0, 3, 0, 3);

        var pieces = LibraryLinks.Tokenize(text, _edition, _cur?.N);
        bool hasLinks = pieces.Any(p => p.IsLink);
        if (!hasLinks)
        {
            return new TextBlock
            {
                Text = text, TextWrapping = TextWrapping.Wrap, FontSize = 14,
                LineHeight = 23, Foreground = color, Margin = margin,
            };
        }

        var panel = new WrapPanel { Orientation = Orientation.Horizontal, Margin = margin };
        foreach (var piece in pieces)
        {
            if (!piece.IsLink)
            {
                panel.Children.Add(new TextBlock
                {
                    Text = piece.Text, TextWrapping = TextWrapping.Wrap, FontSize = 14,
                    LineHeight = 23, Foreground = color,
                });
            }
            else
            {
                var t = piece.Target!;
                var link = new Button
                {
                    Content = piece.Text,
                    Padding = new Thickness(0),
                    Margin = new Thickness(0),
                    Background = Brushes.Transparent,
                    BorderThickness = new Thickness(0),
                    Foreground = Pal.B("#e0b072"),
                    FontSize = 14,
                    Cursor = new Avalonia.Input.Cursor(Avalonia.Input.StandardCursorType.Hand),
                    VerticalAlignment = VerticalAlignment.Top,
                };
                ToolTip.SetTip(link, "Открыть: " + piece.Text);
                var target = t;
                link.Click += (_, _) => OpenEntry(target.Cat, target.Name, target.Edition);
                panel.Children.Add(link);
            }
        }
        return panel;
    }

    private static string Cap(string s) =>
        string.IsNullOrEmpty(s) ? s : char.ToUpperInvariant(s[0]) + s[1..];

    private Control Callout(string title, string text)
    {
        var sp = new StackPanel { Spacing = 4 };
        sp.Children.Add(new TextBlock
        {
            Text = title.ToUpperInvariant(), FontSize = 10.5, LetterSpacing = 0.8,
            FontWeight = FontWeight.Bold, Foreground = Pal.B("#e0b072"),
        });
        sp.Children.Add(ParagraphBlock(text));
        return new Border
        {
            Background = Pal.B("#221b16"),
            BorderBrush = Pal.B("#4a3728"),
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(10),
            Padding = new Thickness(14, 10),
            Margin = new Thickness(0, 8, 0, 4),
            Child = sp,
        };
    }

    private static string RarityHex(string rar) => rar switch
    {
        "обычный" => "#9c8b78",
        "необычный" => "#6fae74",
        "редкий" => "#6d9fe0",
        "очень редкий" => "#a07ce0",
        "легендарный" => "#e0a94a",
        "артефакт" => "#cf6a7d",
        _ => "#b7a794",
    };
}
