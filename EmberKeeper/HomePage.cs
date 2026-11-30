using System;
using System.IO;
using System.Linq;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Controls.Primitives;
using Avalonia.Controls.Shapes;
using Avalonia.Layout;
using Avalonia.Media;

namespace EmberKeeper;

/// <summary>Главная панель рабочего пространства мастера.</summary>
public sealed class HomePage : UserControl
{
    public Action<int>? Navigate;
    public Action? OnExport;
    public Action? OnImport;
    public Action? OnPause;
    public Action? OnFinish;
    public Action? OnUpdates;

    private static Color Ink => Pal.C("#efe3d2");
    private static Color Muted => Pal.C("#9c8b78");
    private static Color Accent => Pal.C("#58b3ae");
    private static Color Line => Pal.C("#352a21");
    private static Color Panel => Pal.C("#1c1714");

    public HomePage()
    {
        Content = new ScrollViewer
        {
            Content = BuildBody(),
            HorizontalScrollBarVisibility = ScrollBarVisibility.Disabled,
            VerticalScrollBarVisibility = ScrollBarVisibility.Auto
        };
    }

    private Control BuildBody()
    {
        var root = new StackPanel { Margin = new Thickness(30, 26, 30, 34), Spacing = 22 };
        var heading = new Grid { ColumnDefinitions = new ColumnDefinitions("*,Auto") };
        var intro = new StackPanel { Spacing = 5 };
        intro.Children.Add(Label("РАБОЧЕЕ ПРОСТРАНСТВО"));
        intro.Children.Add(new TextBlock
        {
            Text = "Добро пожаловать в EmberKeeper",
            FontFamily = new FontFamily(Fonts.Heading), FontSize = 30,
            FontWeight = FontWeight.Bold, Foreground = new SolidColorBrush(Ink)
        });
        intro.Children.Add(new TextBlock
        {
            Text = "Подготовка кампании и управление игрой — в одном рабочем пространстве.",
            FontSize = 13, Foreground = new SolidColorBrush(Muted), TextWrapping = TextWrapping.Wrap
        });
        heading.Children.Add(intro);
        var headActions = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8, VerticalAlignment = VerticalAlignment.Center };
        var updates = ActionButton("Обновления", "refresh");
        updates.Click += (_, _) => OnUpdates?.Invoke();
        headActions.Children.Add(updates);
        var importTop = ActionButton("Импорт", "upload");
        importTop.Click += (_, _) => OnImport?.Invoke();
        headActions.Children.Add(importTop);
        Grid.SetColumn(headActions, 1);
        heading.Children.Add(headActions);
        root.Children.Add(heading);

        root.Children.Add(BuildSessionCard());
        root.Children.Add(BuildStats());

        var workspace = new Grid { ColumnDefinitions = new ColumnDefinitions("1.45*,*"), ColumnSpacing = 16 };
        workspace.Children.Add(BuildModules());
        var side = BuildSidePanel();
        Grid.SetColumn(side, 1);
        workspace.Children.Add(side);
        root.Children.Add(workspace);
        return root;
    }

    private Control BuildSessionCard()
    {
        var card = new Border
        {
            Background = new SolidColorBrush(Pal.C(Pal.Dark ? "#192a2b" : "#e5f1ef")),
            BorderBrush = new SolidColorBrush(Pal.C(Pal.Dark ? "#315052" : "#bfd6d2")),
            BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(14), Padding = new Thickness(22)
        };
        var grid = new Grid { ColumnDefinitions = new ColumnDefinitions("*,Auto"), RowDefinitions = new RowDefinitions("Auto,Auto,Auto") };
        var top = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8 };
        top.Children.Add(new Ellipse { Width = 8, Height = 8, Fill = new SolidColorBrush(Pal.C("#7fa66e")), VerticalAlignment = VerticalAlignment.Center });
        top.Children.Add(Label("ВАША КАМПАНИЯ"));
        grid.Children.Add(top);
        var title = new TextBlock
        {
            Text = "Продолжить подготовку", FontFamily = new FontFamily(Fonts.Heading),
            FontSize = 23, FontWeight = FontWeight.Bold, Foreground = new SolidColorBrush(Ink),
            Margin = new Thickness(0, 10, 0, 4)
        };
        Grid.SetRow(title, 1); grid.Children.Add(title);
        var subtitle = new TextBlock
        {
            Text = LastSession(), FontSize = 12.5, Foreground = new SolidColorBrush(Muted),
            TextWrapping = TextWrapping.Wrap
        };
        Grid.SetRow(subtitle, 2); grid.Children.Add(subtitle);
        var actions = new StackPanel { Spacing = 8, VerticalAlignment = VerticalAlignment.Center };
        var map = PrimaryButton("Открыть игровое поле");
        map.Click += (_, _) => Navigate?.Invoke(1);
        actions.Children.Add(map);
        var slides = ActionButton("Подготовить сцену", "presentation");
        slides.Click += (_, _) => Navigate?.Invoke(3);
        actions.Children.Add(slides);
        Grid.SetColumn(actions, 1); Grid.SetRowSpan(actions, 3); grid.Children.Add(actions);
        card.Child = grid;
        return card;
    }

    private Control BuildStats()
    {
        var stats = new UniformGrid { Columns = 5 };
        stats.Children.Add(Stat("Локации", SafeCount(() => MapStore.Load().Maps.Count), "map"));
        stats.Children.Add(Stat("Герои", SafeCount(() => HeroStore.Load().Count), "users"));
        stats.Children.Add(Stat("NPC", SafeCount(() => NpcStore.Load().Count), "user"));
        stats.Children.Add(Stat("Сцены", SafeCount(() => SceneStore.Load().Count), "image"));
        stats.Children.Add(Stat("В инициативе", SafeCount(() => InitStore.Load().Count), "swords"));
        return stats;
    }

    private Control Stat(string label, int value, string icon)
    {
        var details = new StackPanel { Spacing = 3 };
        details.Children.Add(new TextBlock { Text = value.ToString(), FontFamily = new FontFamily(Fonts.Heading), FontSize = 24, FontWeight = FontWeight.Bold, Foreground = new SolidColorBrush(Ink) });
        details.Children.Add(new TextBlock { Text = label, FontSize = 10.5, Foreground = new SolidColorBrush(Muted) });
        var row = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 9 };
        row.Children.Add(new Border
        {
            Width = 32, Height = 32, CornerRadius = new CornerRadius(9),
            Background = new SolidColorBrush(Pal.C(Pal.Dark ? "#243b3c" : "#d7e9e6")),
            Child = Icons.Make(icon, 17, "#58b3ae"), VerticalAlignment = VerticalAlignment.Center
        });
        row.Children.Add(details);
        return new Border
        {
            Background = Res("AppCard", Panel), BorderBrush = Res("AppCardLine", Line),
            BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(11),
            Padding = new Thickness(12, 10), Margin = new Thickness(0, 0, 9, 0), Child = row
        };
    }

    private Control BuildModules()
    {
        var section = new StackPanel { Spacing = 12 };
        section.Children.Add(SectionTitle("Инструменты мастера", "Быстрый доступ к основным разделам"));
        var grid = new UniformGrid { Columns = 2 };
        var items = new (int Index, string Icon, string Title, string Description, string Tag)[]
        {
            (1, "map", "Игровое поле", "Карты, токены, туман войны и локации", "ИГРОВОЙ СТОЛ"),
            (2, "bolt", "Инициатива", "Очередность ходов, раунды и здоровье", "БОЙ"),
            (3, "slides", "Сцены и презентации", "Визуальная подача приключения игрокам", "ЭКРАН ИГРОКОВ"),
            (4, "person", "Персонажи", "Листы героев и управление группой", "КАМПАНИЯ"),
            (5, "book", "Библиотека правил", "Заклинания, предметы и бестиарий", "СПРАВОЧНИК"),
            (6, "users", "NPC и фракции", "Персонажи мира и их связи", "МИР"),
            (7, "link", "Связи", "Отношения между героями и организациями", "МИР"),
            (8, "sparkle", "Справочник состояний", "Эффекты и игровые состояния", "ПРАВИЛА")
        };
        foreach (var item in items)
        {
            var tile = new Border
            {
                Background = Res("AppCard", Panel), BorderBrush = Res("AppCardLine", Line),
                BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(12),
                Padding = new Thickness(14), Margin = new Thickness(0, 0, 10, 10),
                Cursor = new Avalonia.Input.Cursor(Avalonia.Input.StandardCursorType.Hand)
            };
            var body = new StackPanel { Spacing = 7 };
            var head = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 9 };
            head.Children.Add(new Border
            {
                Width = 34, Height = 34, CornerRadius = new CornerRadius(10),
                Background = new SolidColorBrush(Pal.C(Pal.Dark ? "#243b3c" : "#d7e9e6")),
                Child = Icons.Make(item.Icon, 18, "#58b3ae")
            });
            head.Children.Add(new TextBlock { Text = item.Title, FontSize = 14, FontWeight = FontWeight.Bold, Foreground = new SolidColorBrush(Ink), VerticalAlignment = VerticalAlignment.Center });
            body.Children.Add(head);
            body.Children.Add(new TextBlock { Text = item.Description, FontSize = 11.5, Foreground = new SolidColorBrush(Muted), TextWrapping = TextWrapping.Wrap });
            body.Children.Add(new TextBlock { Text = item.Tag, FontSize = 9, FontWeight = FontWeight.Bold, LetterSpacing = 1.2, Foreground = new SolidColorBrush(Accent), Margin = new Thickness(0, 2, 0, 0) });
            tile.Child = body;
            tile.PointerEntered += (_, _) => tile.Background = Res("AppCardHover", Pal.C("#221b16"));
            tile.PointerExited += (_, _) => tile.Background = Res("AppCard", Panel);
            tile.PointerPressed += (_, _) => Navigate?.Invoke(item.Index);
            grid.Children.Add(tile);
        }
        section.Children.Add(grid);
        return section;
    }

    private Control BuildSidePanel()
    {
        var side = new StackPanel { Spacing = 14 };
        side.Children.Add(SectionTitle("Быстрые действия", "Часто используемые операции"));
        var quick = new StackPanel { Spacing = 8 };
        var export = ActionButton("Экспортировать кампанию", "download");
        export.Click += (_, _) => OnExport?.Invoke(); quick.Children.Add(export);
        var import = ActionButton("Импортировать кампанию", "upload");
        import.Click += (_, _) => OnImport?.Invoke(); quick.Children.Add(import);
        var pause = ActionButton("Пауза экрана игроков", "pause");
        pause.Click += (_, _) => OnPause?.Invoke(); quick.Children.Add(pause);
        var finish = ActionButton("Завершить сессию", "flag");
        finish.Click += (_, _) => OnFinish?.Invoke(); quick.Children.Add(finish);
        side.Children.Add(Card(quick));

        side.Children.Add(SectionTitle("Подсказки", "Горячие клавиши"));
        var tips = new StackPanel { Spacing = 10 };
        tips.Children.Add(Tip("Ctrl + P", "Экран игроков"));
        tips.Children.Add(Tip("Ctrl + D", "Бросок костей"));
        tips.Children.Add(Tip("Ctrl + F", "Глобальный поиск"));
        side.Children.Add(Card(tips));
        side.Children.Add(new TextBlock
        {
            Text = "EmberKeeper " + Updater.Version + (Updater.Version.StartsWith("1.0") ? " · demo" : "") + Environment.NewLine + "Лицензия: " + License.Describe(),
            FontSize = 10, Foreground = new SolidColorBrush(Muted), TextWrapping = TextWrapping.Wrap
        });
        return side;
    }

    private static Control Tip(string key, string description)
    {
        var row = new Grid { ColumnDefinitions = new ColumnDefinitions("72,*") };
        row.Children.Add(new TextBlock { Text = key, FontSize = 10, FontWeight = FontWeight.Bold, Foreground = new SolidColorBrush(Accent) });
        var text = new TextBlock { Text = description, FontSize = 11, Foreground = new SolidColorBrush(Muted), TextWrapping = TextWrapping.Wrap };
        Grid.SetColumn(text, 1); row.Children.Add(text);
        return row;
    }

    private static Control SectionTitle(string title, string subtitle)
    {
        var panel = new StackPanel { Spacing = 3 };
        panel.Children.Add(new TextBlock { Text = title, FontSize = 16, FontWeight = FontWeight.Bold, Foreground = new SolidColorBrush(Ink) });
        panel.Children.Add(new TextBlock { Text = subtitle, FontSize = 11, Foreground = new SolidColorBrush(Muted) });
        return panel;
    }

    private static TextBlock Label(string text) => new()
    {
        Text = text, FontSize = 9.5, FontWeight = FontWeight.Bold,
        LetterSpacing = 1.4, Foreground = new SolidColorBrush(Accent)
    };

    private static Control Card(Control content) => new Border
    {
        Background = Res("AppCard", Panel), BorderBrush = Res("AppCardLine", Line),
        BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(12),
        Padding = new Thickness(14), Child = content
    };

    private static Button ActionButton(string text, string icon) => new()
    {
        Content = Icons.Row(icon, text, 14, "#efe3d2", "#efe3d2"),
        HorizontalContentAlignment = HorizontalAlignment.Left,
        HorizontalAlignment = HorizontalAlignment.Stretch,
        Padding = new Thickness(12, 9), Background = Res("AppCard", Panel),
        BorderBrush = Res("AppCardLine", Line), BorderThickness = new Thickness(1),
        CornerRadius = new CornerRadius(9)
    };

    private static Button PrimaryButton(string text) => new()
    {
        Content = text, HorizontalContentAlignment = HorizontalAlignment.Center,
        HorizontalAlignment = HorizontalAlignment.Stretch, Padding = new Thickness(14, 10),
        Background = new SolidColorBrush(Accent), Foreground = new SolidColorBrush(Pal.C("#100d0b")),
        BorderThickness = new Thickness(0), CornerRadius = new CornerRadius(9), FontWeight = FontWeight.Bold
    };

    private static IBrush Res(string key, Color fallback) =>
        Avalonia.Application.Current?.Resources[key] as IBrush ?? new SolidColorBrush(fallback);

    private static int SafeCount(Func<int> get) { try { return get(); } catch { return 0; } }

    private static string LastSession()
    {
        try
        {
            var dir = MapStore.Dir;
            if (!Directory.Exists(dir)) return "Пока нет сохранённых игровых данных. Начните с карты, героев или библиотеки.";
            var newest = Directory.GetFiles(dir, "*.json").Select(File.GetLastWriteTime).DefaultIfEmpty().Max();
            return newest == default ? "Пока нет сохранённых игровых данных." : "Последнее изменение данных: " + newest.ToString("dd.MM.yyyy · HH:mm");
        }
        catch { return "Не удалось получить сведения о последнем сохранении."; }
    }
}