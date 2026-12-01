using System;
using System.Collections.Generic;
using System.Linq;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Layout;
using Avalonia.Media;

namespace EmberKeeper;

public sealed class ChatArchiveWindow : Window
{
    private readonly IReadOnlyList<SessionChatArchiveEntry> _entries;
    private readonly TextBox _search;
    private readonly ComboBox _channel;
    private readonly ListBox _list;
    private readonly TextBlock _count;

    public ChatArchiveWindow(SessionChatArchive archive)
    {
        Title = "EmberKeeper — архив чатов";
        Width = 820;
        Height = 720;
        MinWidth = 480;
        MinHeight = 420;
        WindowStartupLocation = WindowStartupLocation.CenterOwner;
        Background = Pal.B("#111820");

        _entries = archive.LoadRecent(SessionChatArchive.MaxArchiveEntries);

        var root = new Grid
        {
            RowDefinitions = new RowDefinitions("Auto,Auto,*,Auto"),
            Margin = new Thickness(20)
        };

        var header = new StackPanel { Spacing = 5, Margin = new Thickness(0, 0, 0, 14) };
        header.Children.Add(new TextBlock
        {
            Text = "Архив переписки кампании",
            FontSize = 22,
            FontWeight = FontWeight.Bold,
            Foreground = Pal.B("#edf3f5")
        });
        header.Children.Add(new TextBlock
        {
            Text = "Сообщения сохраняются только на компьютере мастера. Личные переписки включены в архив и экспорт кампании.",
            FontSize = 11.5,
            Foreground = Pal.B("#c8a878"),
            TextWrapping = TextWrapping.Wrap
        });
        root.Children.Add(header);

        var filters = new Grid
        {
            ColumnDefinitions = new ColumnDefinitions("*,170"),
            ColumnSpacing = 10,
            Margin = new Thickness(0, 0, 0, 12)
        };
        _search = new TextBox
        {
            Watermark = "Поиск по тексту, отправителю или адресату…",
            Background = Pal.B("#1a2630"),
            Foreground = Pal.B("#edf3f5"),
            Padding = new Thickness(10, 8)
        };
        _search.TextChanged += (_, _) => RefreshList();
        filters.Children.Add(_search);

        _channel = new ComboBox
        {
            ItemsSource = new[] { "Все сообщения", "Общий чат", "Личные сообщения" },
            SelectedIndex = 0,
            HorizontalAlignment = HorizontalAlignment.Stretch
        };
        _channel.SelectionChanged += (_, _) => RefreshList();
        Grid.SetColumn(_channel, 1);
        filters.Children.Add(_channel);
        Grid.SetRow(filters, 1);
        root.Children.Add(filters);

        _list = new ListBox
        {
            Background = Pal.B("#18232c"),
            Foreground = Pal.B("#e3ebef"),
            BorderBrush = Pal.B("#2b3b46"),
            BorderThickness = new Thickness(1),
            Padding = new Thickness(8)
        };
        Grid.SetRow(_list, 2);
        root.Children.Add(_list);

        var footer = new Grid
        {
            ColumnDefinitions = new ColumnDefinitions("*,Auto"),
            ColumnSpacing = 10,
            Margin = new Thickness(0, 12, 0, 0)
        };
        _count = new TextBlock
        {
            Text = "",
            FontSize = 11,
            Foreground = Pal.B("#9babb4"),
            VerticalAlignment = VerticalAlignment.Center
        };
        footer.Children.Add(_count);
        var close = new Button
        {
            Content = "Закрыть",
            Padding = new Thickness(14, 7),
            Background = Pal.B("#263640"),
            Foreground = Pal.B("#edf3f5"),
            BorderBrush = Pal.B("#3b4e59"),
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(8)
        };
        close.Click += (_, _) => Close();
        Grid.SetColumn(close, 1);
        footer.Children.Add(close);
        Grid.SetRow(footer, 3);
        root.Children.Add(footer);

        Content = root;
        RefreshList();
    }

    private void RefreshList()
    {
        var query = _search.Text?.Trim() ?? "";
        var scope = _channel.SelectedIndex;
        var filtered = _entries.Where(entry =>
        {
            if (scope == 1 && entry.Channel != "general") return false;
            if (scope == 2 && entry.Channel != "private") return false;
            if (query.Length == 0) return true;

            return entry.Text.Contains(query, StringComparison.CurrentCultureIgnoreCase) ||
                   entry.SenderName.Contains(query, StringComparison.CurrentCultureIgnoreCase) ||
                   (entry.RecipientName?.Contains(query, StringComparison.CurrentCultureIgnoreCase) ?? false);
        }).ToArray();

        _list.ItemsSource = filtered.Select(FormatEntry).ToArray();
        _count.Text = $"Показано: {filtered.Length:N0} · В архиве загружено: {_entries.Count:N0}";
        if (filtered.Length > 0)
            _list.SelectedIndex = filtered.Length - 1;
    }

    private static string FormatEntry(SessionChatArchiveEntry entry)
    {
        var time = entry.SentAt.ToLocalTime().ToString("dd.MM.yyyy HH:mm");
        var heading = entry.Channel == "private"
            ? $"ЛИЧНОЕ · {entry.SenderName} → {entry.RecipientName ?? "неизвестный адресат"}"
            : $"ОБЩИЙ ЧАТ · {entry.SenderName}";
        return $"{time}   {heading}{Environment.NewLine}{entry.Text}";
    }
}
