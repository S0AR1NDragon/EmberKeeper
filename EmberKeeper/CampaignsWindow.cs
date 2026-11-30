using System;
using System.Threading.Tasks;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Input;
using Avalonia.Layout;
using Avalonia.Media;

namespace EmberKeeper;

/// <summary>Окно «Кампании»: создание, переименование, переключение и удаление кампаний.</summary>
public sealed class CampaignsWindow : Window
{
    private readonly StackPanel _list;

    public CampaignsWindow()
    {
        Icon = Brand.WindowIcon();
        Title = "EmberKeeper — кампании";
        Width = 620;
        Height = 640;
        CanResize = false;
        SystemDecorations = SystemDecorations.None;
        Background = Brushes.Transparent;
        WindowStartupLocation = WindowStartupLocation.CenterOwner;

        var shell = new Border
        {
            Background = Pal.B("#100d0b"),
            BorderBrush = Pal.B("#352a21"),
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(18),
            ClipToBounds = true,
        };
        var root = new Grid { RowDefinitions = new RowDefinitions("Auto,*") };

        var header = new Border
        {
            Background = Pal.B("#15110e"),
            BorderBrush = Pal.B("#352a21"),
            BorderThickness = new Thickness(0, 0, 0, 1),
            Padding = new Thickness(18, 12),
        };
        var hrow = new Grid { ColumnDefinitions = new ColumnDefinitions("Auto,*,Auto") };
        var title = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 10 };
        title.Children.Add(Brand.Image(26));
        title.Children.Add(new TextBlock
        {
            Text = "Кампании", FontFamily = new FontFamily(Fonts.Heading), FontSize = 18,
            FontWeight = FontWeight.Bold, Foreground = Pal.B("#f6e7cf"), VerticalAlignment = VerticalAlignment.Center,
        });
        hrow.Children.Add(title);
        var close = new Button
        {
            Content = "✕", Width = 30, Height = 26, Padding = new Thickness(0),
            CornerRadius = new CornerRadius(7), FontSize = 12,
            Background = Pal.B("#221b16"), Foreground = Pal.B("#d7c6b2"),
            BorderBrush = Pal.B("#352a21"), BorderThickness = new Thickness(1),
            HorizontalContentAlignment = HorizontalAlignment.Center,
            VerticalContentAlignment = VerticalAlignment.Center,
        };
        close.Click += (_, _) => Close();
        Grid.SetColumn(close, 2);
        hrow.Children.Add(close);
        header.Child = hrow;
        header.PointerPressed += (_, e) =>
        {
            if (e.GetCurrentPoint(this).Properties.IsLeftButtonPressed) BeginMoveDrag(e);
        };
        Grid.SetRow(header, 0);
        root.Children.Add(header);

        var content = new StackPanel { Margin = new Thickness(20, 16, 20, 18), Spacing = 12 };

        content.Children.Add(new TextBlock
        {
            Text = "Карты, сцены, герои, НПС и настройки хранятся внутри кампании. " +
                   "Переключение кампании перезапускает программу.",
            FontSize = 11.5, Foreground = Pal.B("#8d7a66"), TextWrapping = TextWrapping.Wrap,
        });

        var add = new Button
        {
            Content = Icons.Row("plus", "Создать кампанию", 15, "#efe3d2", "#efe3d2"),
            Padding = new Thickness(14, 8), CornerRadius = new CornerRadius(9),
            Background = Pal.B("#cf9245"), Foreground = Pal.B("#241505"),
            BorderBrush = Pal.B("#e0b072"), BorderThickness = new Thickness(1),
            FontWeight = FontWeight.Bold, FontSize = 12.5, HorizontalAlignment = HorizontalAlignment.Left,
        };
        add.Click += async (_, _) =>
        {
            var name = await InputDialog.Prompt(this, "Новая кампания", "Название кампании", "Новая кампания");
            if (name == null) return;
            CampaignManager.Create(name);
            Program.RestartApp();
        };
        content.Children.Add(add);

        _list = new StackPanel { Spacing = 8 };
        content.Children.Add(new ScrollViewer
        {
            Content = _list,
            Height = 380,
            HorizontalScrollBarVisibility = Avalonia.Controls.Primitives.ScrollBarVisibility.Disabled,
        });

        var footer = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 10, HorizontalAlignment = HorizontalAlignment.Right };
        var done = new Button
        {
            Content = "Закрыть", Padding = new Thickness(16, 8), CornerRadius = new CornerRadius(9),
            Background = Pal.B("#221b16"), Foreground = Pal.B("#efe3d2"),
            BorderBrush = Pal.B("#352a21"), BorderThickness = new Thickness(1), FontSize = 12.5,
        };
        done.Click += (_, _) => Close();
        footer.Children.Add(done);
        content.Children.Add(footer);

        var scroll = new ScrollViewer { Content = content, HorizontalScrollBarVisibility = Avalonia.Controls.Primitives.ScrollBarVisibility.Disabled };
        Grid.SetRow(scroll, 1);
        root.Children.Add(scroll);
        shell.Child = root;
        Content = shell;

        RefreshList();
    }

    private void RefreshList()
    {
        _list.Children.Clear();
        var active = CampaignManager.Active;
        foreach (var c in CampaignManager.All)
        {
            bool isActive = active != null && c.Id == active.Id;
            var border = new Border
            {
                Background = isActive ? Pal.B("#2a211a") : Pal.B("#1c1714"),
                BorderBrush = isActive ? Pal.B("#e0b072") : Pal.B("#352a21"),
                BorderThickness = new Thickness(isActive ? 2 : 1),
                CornerRadius = new CornerRadius(12),
                Padding = new Thickness(14, 10),
            };
            var grid = new Grid { ColumnDefinitions = new ColumnDefinitions("*,Auto") };
            var info = new StackPanel { Spacing = 2 };
            info.Children.Add(new TextBlock
            {
                Text = c.Name, FontFamily = new FontFamily(Fonts.Heading), FontSize = 15,
                FontWeight = FontWeight.Bold, Foreground = Pal.B("#f6e7cf"),
            });
            info.Children.Add(new TextBlock
            {
                Text = (isActive ? "активна · " : "") + "создана " + c.Created,
                FontSize = 10.5, Foreground = Pal.B("#9c8b78"),
            });
            grid.Children.Add(info);

            var actions = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6, VerticalAlignment = VerticalAlignment.Center };
            if (!isActive)
            {
                var open = SmallBtn("Открыть", true);
                open.Click += (_, _) => { CampaignManager.SetActive(c.Id); Program.RestartApp(); };
                actions.Children.Add(open);
            }
            var rename = SmallBtn("Переименовать", false);
            rename.Click += async (_, _) =>
            {
                var name = await InputDialog.Prompt(this, "Переименовать кампанию", "Название", c.Name);
                if (name == null) return;
                CampaignManager.Rename(c.Id, name);
                RefreshList();
            };
            actions.Children.Add(rename);
            if (CampaignManager.All.Count > 1)
            {
                var del = SmallBtn("Удалить", false);
                del.Click += async (_, _) =>
                {
                    if (!await InputDialog.Confirm(this, "Удалить кампанию «" + c.Name + "»?\n\nВсе карты, герои и НПС этой кампании будут удалены.")) return;
                    CampaignManager.Delete(c.Id);
                    RefreshList();
                };
                actions.Children.Add(del);
            }
            Grid.SetColumn(actions, 1);
            grid.Children.Add(actions);
            border.Child = grid;
            _list.Children.Add(border);
        }
    }

    private Button SmallBtn(string text, bool accent) => new()
    {
        Content = text, Padding = new Thickness(10, 5), CornerRadius = new CornerRadius(8),
        FontSize = 11.5,
        Background = accent ? Pal.B("#cf9245") : Pal.B("#221b16"),
        Foreground = accent ? Pal.B("#241505") : Pal.B("#efe3d2"),
        BorderBrush = accent ? Pal.B("#e0b072") : Pal.B("#352a21"),
        BorderThickness = new Thickness(1),
    };
}

/// <summary>Небольшой диалог ввода/подтверждения в стиле программы.</summary>
public static class InputDialog
{
    public static async Task<string?> Prompt(Window owner, string title, string label, string initial)
    {
        var win = Create(title, 460, 210);
        var box = new TextBox
        {
            Text = initial, FontSize = 13,
            Background = Pal.B("#15110e"), Foreground = Pal.B("#efe3d2"),
            BorderBrush = Pal.B("#352a21"), BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(8), Padding = new Thickness(10, 6),
        };
        string? result = null;
        var root = Body(win, out var content);
        content.Children.Add(new TextBlock { Text = label, FontSize = 11, Foreground = Pal.B("#9c8b78") });
        content.Children.Add(box);
        var buttons = Buttons();
        var ok = Btn("Сохранить", true);
        ok.Click += (_, _) => { result = box.Text?.Trim(); win.Close(); };
        var cancel = Btn("Отмена", false);
        cancel.Click += (_, _) => { result = null; win.Close(); };
        buttons.Children.Add(ok);
        buttons.Children.Add(cancel);
        content.Children.Add(buttons);
        win.Content = root;
        await win.ShowDialog(owner);
        return string.IsNullOrWhiteSpace(result) ? null : result;
    }

    public static async Task<bool> Confirm(Window owner, string text)
    {
        var win = Create("Подтверждение", 460, 230);
        bool okResult = false;
        var root = Body(win, out var content);
        content.Children.Add(new TextBlock
        {
            Text = text, FontSize = 12.5, Foreground = Pal.B("#efe3d2"), TextWrapping = TextWrapping.Wrap,
        });
        var buttons = Buttons();
        var yes = Btn("Удалить", true);
        yes.Click += (_, _) => { okResult = true; win.Close(); };
        var no = Btn("Отмена", false);
        no.Click += (_, _) => { win.Close(); };
        buttons.Children.Add(yes);
        buttons.Children.Add(no);
        content.Children.Add(buttons);
        win.Content = root;
        await win.ShowDialog(owner);
        return okResult;
    }

    private static Window Create(string title, double w, double h) => new()
    {
        Title = title,
        Width = w,
        Height = h,
        CanResize = false,
        SystemDecorations = SystemDecorations.None,
        Background = Pal.B("#100d0b"),
        WindowStartupLocation = WindowStartupLocation.CenterOwner,
    };

    private static Border Body(Window win, out StackPanel content)
    {
        content = new StackPanel { Margin = new Thickness(20, 16, 20, 16), Spacing = 10 };
        return new Border
        {
            Background = Pal.B("#100d0b"),
            BorderBrush = Pal.B("#352a21"),
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(14),
            Child = content,
        };
    }

    private static StackPanel Buttons() => new()
    {
        Orientation = Orientation.Horizontal,
        Spacing = 8,
        HorizontalAlignment = HorizontalAlignment.Right,
        Margin = new Thickness(0, 6, 0, 0),
    };

    private static Button Btn(string text, bool accent) => new()
    {
        Content = text, Padding = new Thickness(14, 7), CornerRadius = new CornerRadius(9),
        FontSize = 12,
        Background = accent ? Pal.B("#cf9245") : Pal.B("#221b16"),
        Foreground = accent ? Pal.B("#241505") : Pal.B("#efe3d2"),
        BorderBrush = accent ? Pal.B("#e0b072") : Pal.B("#352a21"),
        BorderThickness = new Thickness(1),
        FontWeight = accent ? FontWeight.Bold : FontWeight.Normal,
    };
}
