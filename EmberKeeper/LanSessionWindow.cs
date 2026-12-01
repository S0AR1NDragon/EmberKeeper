using System;
using System.Linq;
using System.Collections.Generic;
using System.Text.Json;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Layout;
using Avalonia.Media;
using Avalonia.Threading;
using EmberKeeper.Networking;

namespace EmberKeeper;

public sealed class LanSessionWindow : Window
{
    private readonly TextBox _portBox;
    private readonly ComboBox _interfaceBox;
    private readonly TextBlock _status;
    private readonly TextBlock _address;
    private readonly TextBlock _pairingCode;
    private readonly TextBlock _players;
    private readonly ComboBox _assignmentPlayer;
    private readonly ComboBox _assignmentHero;
    private readonly TextBlock _chatLog;
    private readonly ComboBox _chatTarget;
    private readonly TextBox _chatInput;
    private readonly TextBox _shareText;
    private readonly ComboBox _editMode;
    private readonly Button _startButton;
    private readonly Button _stopButton;
    private LanSessionHost? _host;
    private readonly List<string> _recentChat = new();
    private SessionChatArchive? _chatArchive;
    private ChatArchiveWindow? _chatArchiveWindow;
    private bool _archiveWarningShown;
    private bool _showMap;
    private string? _publishedText;

    public Func<PlayerMapSnapshot?>? MapSnapshotProvider { get; set; }

    public void PublishMapSnapshot(PlayerMapSnapshot? snapshot)
    {
        if (!_showMap || _host == null) return;
        _host.PublishSnapshot(CreatePlayerSnapshot(snapshot));
    }

    public LanSessionWindow()
    {
        Title = "EmberKeeper — LAN-сессия";
        Width = 680;
        Height = 720;
        MinWidth = 560;
        MinHeight = 600;
        WindowStartupLocation = WindowStartupLocation.CenterOwner;
        Background = Pal.B("#111820");

        var root = new Grid
        {
            RowDefinitions = new RowDefinitions("Auto,*,Auto"),
            Margin = new Thickness(22)
        };

        var heading = new StackPanel { Spacing = 5 };
        heading.Children.Add(new TextBlock
        {
            Text = "Локальная игровая сессия",
            FontSize = 23,
            FontWeight = FontWeight.Bold,
            Foreground = Pal.B("#edf3f5")
        });
        heading.Children.Add(new TextBlock
        {
            Text = "Компьютер мастера выступает хостом. Игроки подключаются к нему через одну Wi-Fi или Ethernet сеть.",
            FontSize = 12.5,
            Foreground = Pal.B("#9cabb4"),
            TextWrapping = TextWrapping.Wrap
        });
        root.Children.Add(heading);

        var body = new StackPanel { Spacing = 14, Margin = new Thickness(0, 20, 0, 12) };
        Grid.SetRow(body, 1);

        body.Children.Add(Section("СЕТЕВОЙ АДАПТЕР"));
        _interfaceBox = new ComboBox
        {
            ItemsSource = LanSessionHost.GetLocalIPv4Addresses(),
            SelectedIndex = 0,
            HorizontalAlignment = HorizontalAlignment.Stretch
        };
        body.Children.Add(_interfaceBox);

        body.Children.Add(Section("ПОДКЛЮЧЕНИЕ"));
        var portRow = new Grid { ColumnDefinitions = new ColumnDefinitions("*,Auto"), ColumnSpacing = 10 };
        _portBox = new TextBox
        {
            Text = LanSessionHost.DefaultPort.ToString(),
            Watermark = "Порт",
            Width = 140,
            HorizontalAlignment = HorizontalAlignment.Left,
            Background = Pal.B("#1a2630"),
            Foreground = Pal.B("#edf3f5")
        };
        portRow.Children.Add(_portBox);
        _startButton = MakeButton("Запустить хост", true);
        _startButton.Click += async (_, _) => await StartHostAsync();
        Grid.SetColumn(_startButton, 1);
        portRow.Children.Add(_startButton);
        body.Children.Add(portRow);

        _status = new TextBlock
        {
            Text = "Хост не запущен",
            FontSize = 13,
            Foreground = Pal.B("#d2a66b")
        };
        body.Children.Add(_status);

        var addressCard = Card();
        var addressStack = new StackPanel { Spacing = 7 };
        addressStack.Children.Add(Label("АДРЕСА В ЭТОЙ СЕТИ"));
        _address = new TextBlock
        {
            Text = "После запуска здесь появятся адреса для игроков.",
            FontSize = 13,
            Foreground = Pal.B("#e1e9ed"),
            TextWrapping = TextWrapping.Wrap
        };
        addressStack.Children.Add(_address);
        addressCard.Child = addressStack;
        body.Children.Add(addressCard);

        var codeCard = Card();
        var codeGrid = new Grid { ColumnDefinitions = new ColumnDefinitions("*,Auto"), ColumnSpacing = 12 };
        var codeStack = new StackPanel { Spacing = 5 };
        codeStack.Children.Add(Label("КОД ПОДКЛЮЧЕНИЯ"));
        _pairingCode = new TextBlock
        {
            Text = "────────────",
            FontFamily = new FontFamily("Consolas"),
            FontSize = 27,
            FontWeight = FontWeight.Bold,
            Foreground = Pal.B("#8bd6c2")
        };
        codeStack.Children.Add(_pairingCode);
        codeGrid.Children.Add(codeStack);
        var copyButton = MakeButton("Копировать", false);
        copyButton.Click += async (_, _) =>
        {
            var clipboard = TopLevel.GetTopLevel(this)?.Clipboard;
            if (clipboard != null && _host != null)
                await clipboard.SetTextAsync(_host.PairingCode);
        };
        Grid.SetColumn(copyButton, 1);
        codeGrid.Children.Add(copyButton);
        codeCard.Child = codeGrid;
        body.Children.Add(codeCard);

        body.Children.Add(Section("УЧАСТНИКИ"));
        _players = new TextBlock
        {
            Text = "Пока никто не подключился.",
            FontSize = 12.5,
            Foreground = Pal.B("#d9e2e7"),
            TextWrapping = TextWrapping.Wrap
        };
        body.Children.Add(_players);

        body.Children.Add(Section("НАЗНАЧЕНИЕ ЛИСТОВ ПЕРСОНАЖЕЙ"));
        var assignmentGrid = new Grid
        {
            ColumnDefinitions = new ColumnDefinitions("*,*"),
            ColumnSpacing = 8
        };
        _assignmentPlayer = new ComboBox
        {
            ItemsSource = Array.Empty<PlayerChoice>(),
            HorizontalAlignment = HorizontalAlignment.Stretch
        };
        _assignmentHero = new ComboBox
        {
            ItemsSource = HeroStore.Load().Select(h => new HeroChoice(h.Id, h.Name)).ToArray(),
            HorizontalAlignment = HorizontalAlignment.Stretch
        };
        assignmentGrid.Children.Add(_assignmentPlayer);
        Grid.SetColumn(_assignmentHero, 1);
        assignmentGrid.Children.Add(_assignmentHero);
        body.Children.Add(assignmentGrid);
        var assignButton = MakeButton("Назначить лист выбранному игроку", true);
        assignButton.Click += async (_, _) => await AssignSelectedCharacterAsync();
        body.Children.Add(assignButton);

        body.Children.Add(Section("ЧТО ВИДЯТ ИГРОКИ"));
        _shareText = new TextBox
        {
            Watermark = "Текст, который появится у всех игроков…",
            AcceptsReturn = true,
            TextWrapping = TextWrapping.Wrap,
            MinHeight = 88,
            Background = Pal.B("#1a2630"),
            Foreground = Pal.B("#edf3f5")
        };
        body.Children.Add(_shareText);

        var shareActions = new StackPanel
        {
            Orientation = Orientation.Horizontal,
            Spacing = 8
        };
        var publishText = MakeButton("Показать текст", true);
        publishText.Click += (_, _) => PublishText();
        shareActions.Children.Add(publishText);
        var publishMap = MakeButton("Показать карту", false);
        publishMap.Click += (_, _) => PublishMap();
        shareActions.Children.Add(publishMap);
        var clearShare = MakeButton("Очистить экран", false);
        clearShare.Click += (_, _) => ClearPublishedContent();
        shareActions.Children.Add(clearShare);
        body.Children.Add(shareActions);

        body.Children.Add(Section("ПРАВА ИГРОКОВ"));
        _editMode = new ComboBox
        {
            ItemsSource = new[]
            {
                "Полный доступ к листам",
                "Ограниченное редактирование",
                "Только просмотр"
            },
            SelectedIndex = 0,
            HorizontalAlignment = HorizontalAlignment.Stretch
        };
        _editMode.SelectionChanged += (_, _) =>
        {
            if (_host == null) return;
            _host.SetCharacterEditMode(_editMode.SelectedIndex switch
            {
                1 => CharacterEditMode.LimitedAccess,
                2 => CharacterEditMode.ViewOnly,
                _ => CharacterEditMode.FullAccess
            });
        };
        body.Children.Add(_editMode);

        var chatHeading = new Grid
        {
            ColumnDefinitions = new ColumnDefinitions("*,Auto"),
            ColumnSpacing = 10
        };
        chatHeading.Children.Add(Section("ЧАТ СЕССИИ"));
        var openArchive = MakeButton("История переписки", false);
        openArchive.Click += (_, _) => OpenChatArchive();
        Grid.SetColumn(openArchive, 1);
        chatHeading.Children.Add(openArchive);
        body.Children.Add(chatHeading);

        _chatLog = new TextBlock
        {
            Text = "Сообщения игроков будут отображаться здесь. Мастер видит и личные переписки.",
            FontSize = 11.5,
            Foreground = Pal.B("#aebdc5"),
            TextWrapping = TextWrapping.Wrap
        };
        var chatCard = Card();
        chatCard.Child = _chatLog;
        body.Children.Add(chatCard);

        var chatComposer = new Grid
        {
            ColumnDefinitions = new ColumnDefinitions("Auto,*,Auto"),
            ColumnSpacing = 8
        };
        _chatTarget = new ComboBox
        {
            ItemsSource = new[] { new ChatTarget("Общий чат", null) },
            SelectedIndex = 0,
            Width = 150,
            HorizontalAlignment = HorizontalAlignment.Left
        };
        chatComposer.Children.Add(_chatTarget);
        _chatInput = new TextBox
        {
            Watermark = "Сообщение игрокам…",
            Background = Pal.B("#1a2630"),
            Foreground = Pal.B("#edf3f5")
        };
        Grid.SetColumn(_chatInput, 1);
        chatComposer.Children.Add(_chatInput);
        var sendChat = MakeButton("Отправить", true);
        sendChat.Click += async (_, _) => await SendChatAsync();
        Grid.SetColumn(sendChat, 2);
        chatComposer.Children.Add(sendChat);
        body.Children.Add(chatComposer);

        var warning = new TextBlock
        {
            Text = "Безопасность: подключайте только знакомых участников в доверенной локальной сети. Код защищает вход в сессию, но текущая версия транспорта не шифрует трафик. Не открывайте порт роутера в интернет.",
            FontSize = 11,
            Foreground = Pal.B("#d9b17c"),
            TextWrapping = TextWrapping.Wrap
        };
        body.Children.Add(warning);

        var scroll = new ScrollViewer
        {
            Content = body,
            HorizontalScrollBarVisibility = Avalonia.Controls.Primitives.ScrollBarVisibility.Disabled
        };
        root.Children.Add(scroll);

        var footer = new StackPanel
        {
            Orientation = Orientation.Horizontal,
            HorizontalAlignment = HorizontalAlignment.Right,
            Spacing = 10
        };
        Grid.SetRow(footer, 2);
        _stopButton = MakeButton("Остановить хост", false);
        _stopButton.IsEnabled = false;
        _stopButton.Click += async (_, _) => await StopHostAsync();
        footer.Children.Add(_stopButton);
        var closeButton = MakeButton("Закрыть", false);
        closeButton.Click += (_, _) => Close();
        footer.Children.Add(closeButton);
        root.Children.Add(footer);

        Content = root;
        Closed += async (_, _) => await StopHostAsync();
    }

    private async System.Threading.Tasks.Task StartHostAsync()
    {
        if (_host != null) return;
        if (!int.TryParse(_portBox.Text, out var port) || port < 1024 || port > 65535)
        {
            _status.Text = "Укажи порт от 1024 до 65535.";
            return;
        }
        if (_interfaceBox.SelectedItem is not string localIp ||
            !System.Net.IPAddress.TryParse(localIp, out var bindAddress))
        {
            _status.Text = "Не найден частный IPv4-адрес. Подключи компьютер к домашней Wi-Fi или Ethernet сети.";
            return;
        }

        _startButton.IsEnabled = false;
        _status.Text = "Запускаю хост…";
        try
        {
            var host = new LanSessionHost(CampaignManager.ActiveName);
            host.PlayersChanged += OnPlayersChanged;
            host.ChatReceived += OnChatReceived;
            host.CharacterUpdateHandler = ApplyPlayerCharacterUpdateAsync;
            await host.StartAsync(bindAddress!, port);
            _host = host;
            LoadRecentChatFromArchive();
            _pairingCode.Text = host.PairingCode;
            _address.Text = localIp + ":" + host.Port;
            _status.Text = "Хост запущен · порт " + host.Port;
            _players.Text = "Пока никто не подключился.";
            RefreshHeroChoices();
            RefreshAssignmentPlayers(Array.Empty<ConnectedPlayerInfo>());
            _editMode.SelectedIndex = 0;
            _stopButton.IsEnabled = true;
        }
        catch (Exception ex)
        {
            _status.Text = "Не удалось запустить хост: " + ex.Message;
            _startButton.IsEnabled = true;
            _host = null;
        }
    }

    private async System.Threading.Tasks.Task StopHostAsync()
    {
        var host = _host;
        _host = null;
        if (host == null) return;
        // Keep the archive handler attached until all in-flight peer tasks have stopped.
        await host.StopAsync();
        host.PlayersChanged -= OnPlayersChanged;
        host.ChatReceived -= OnChatReceived;
        await host.DisposeAsync();
        _pairingCode.Text = "────────────";
        _address.Text = "После запуска здесь появятся адреса для игроков.";
        _players.Text = "Пока никто не подключился.";
        _status.Text = "Хост остановлен";
        _startButton.IsEnabled = true;
        _stopButton.IsEnabled = false;
    }

    private void PublishText()
    {
        var host = _host;
        if (host == null)
        {
            _status.Text = "Сначала запусти LAN-хост.";
            return;
        }

        var text = _shareText.Text?.Trim() ?? "";
        if (text.Length == 0)
        {
            _status.Text = "Введи текст для публикации игрокам.";
            return;
        }

        _publishedText = text;
        _showMap = false;
        host.PublishSnapshot(CreatePlayerSnapshot(null));
        _status.Text = "Текст опубликован для " + host.ConnectedPlayers.Count + " игроков.";
    }

    private void ClearPublishedContent()
    {
        var host = _host;
        if (host == null)
        {
            _status.Text = "Сначала запусти LAN-хост.";
            return;
        }

        _showMap = false;
        _publishedText = null;
        host.PublishSnapshot(CreatePlayerSnapshot(null));
        _status.Text = "Экран игроков очищен.";
    }

    private void PublishMap()
    {
        var host = _host;
        if (host == null)
        {
            _status.Text = "Сначала запусти LAN-хост.";
            return;
        }

        var map = MapSnapshotProvider?.Invoke();
        if (map == null)
        {
            _status.Text = "Не удалось подготовить безопасную версию карты. Проверь её размер.";
            return;
        }

        _showMap = true;
        _publishedText = null;
        host.PublishSnapshot(CreatePlayerSnapshot(map));
        _status.Text = "Карта «" + map.Name + "» опубликована для игроков.";
    }

    private PlayerSessionSnapshot CreatePlayerSnapshot(PlayerMapSnapshot? map)
    {
        var host = _host ?? throw new InvalidOperationException("LAN-хост не запущен.");
        return new PlayerSessionSnapshot
        {
            SessionId = host.SessionId,
            DisplayName = CampaignManager.ActiveName,
            ConnectedPlayers = host.ConnectedPlayers.Select(p => p.DisplayName).ToArray(),
            CurrentPresentation = _showMap ? "Игровая карта" :
                !string.IsNullOrWhiteSpace(_publishedText) ? "Сообщение мастера" : null,
            CurrentText = _publishedText,
            Map = _showMap ? map : null
        };
    }

    private void OnPlayersChanged(IReadOnlyList<ConnectedPlayerInfo> players)
    {
        Dispatcher.UIThread.Post(() =>
        {
            _players.Text = players.Count == 0
                ? "Пока никто не подключился."
                : string.Join(Environment.NewLine, players.Select((p, i) => (i + 1) + ". " + p.DisplayName));

            RefreshAssignmentPlayers(players);

            var selected = _chatTarget.SelectedItem as ChatTarget;
            var targets = new List<ChatTarget> { new("Общий чат", null) };
            targets.AddRange(players.Select(p => new ChatTarget(p.DisplayName + " · личный", p.Id)));
            _chatTarget.ItemsSource = targets;
            var selectedIndex = selected?.PlayerId == null
                ? 0
                : targets.FindIndex(t => t.PlayerId == selected.PlayerId);
            _chatTarget.SelectedIndex = selectedIndex >= 0 ? selectedIndex : 0;
        });
    }

    private void RefreshAssignmentPlayers(IReadOnlyList<ConnectedPlayerInfo> players)
    {
        var selected = _assignmentPlayer.SelectedItem as PlayerChoice;
        var choices = players.Select(p => new PlayerChoice(p.Id, p.DisplayName)).ToList();
        _assignmentPlayer.ItemsSource = choices;
        var index = selected == null ? 0 : choices.FindIndex(p => p.PlayerId == selected.PlayerId);
        _assignmentPlayer.SelectedIndex = choices.Count == 0 ? -1 : (index >= 0 ? index : 0);
    }

    private void RefreshHeroChoices()
    {
        var selected = _assignmentHero.SelectedItem as HeroChoice;
        var allHeroes = HeroStore.LoadAll();
        var knownIds = allHeroes.Select(h => h.Id).ToHashSet(StringComparer.Ordinal);
        allHeroes.AddRange(HeroStore.Load().Where(h => !knownIds.Contains(h.Id)));

        var choices = allHeroes
            .Select(h => new HeroChoice(h.Id, string.IsNullOrWhiteSpace(h.CampaignLabel)
                ? h.Name
                : h.Name + " · " + h.CampaignLabel))
            .OrderBy(h => h.Name, StringComparer.CurrentCultureIgnoreCase)
            .ToList();
        _assignmentHero.ItemsSource = choices;
        var index = selected == null ? 0 : choices.FindIndex(h => h.CharacterId == selected.CharacterId);
        _assignmentHero.SelectedIndex = choices.Count == 0 ? -1 : (index >= 0 ? index : 0);
    }

    private async System.Threading.Tasks.Task AssignSelectedCharacterAsync()
    {
        var host = _host;
        if (host == null)
        {
            _status.Text = "Сначала запусти LAN-хост.";
            return;
        }

        if (_assignmentPlayer.SelectedItem is not PlayerChoice player ||
            _assignmentHero.SelectedItem is not HeroChoice hero)
        {
            _status.Text = "Выбери подключённого игрока и персонажа.";
            return;
        }

        try
        {
            var character = HeroStore.LoadAll().FirstOrDefault(h => h.Id == hero.CharacterId)
                ?? HeroStore.Load().FirstOrDefault(h => h.Id == hero.CharacterId);
            if (character == null)
            {
                _status.Text = "Персонаж больше не найден. Обнови список героев.";
                RefreshHeroChoices();
                return;
            }

            host.AssignCharacterToPlayer(player.PlayerId, hero.CharacterId);
            await host.PublishCharacterSnapshotAsync(player.PlayerId, CreatePlayerCharacter(character));
            _status.Text = $"Игроку «{player.Name}» назначен лист «{character.Name}».";
        }
        catch (Exception ex)
        {
            _status.Text = "Не удалось назначить лист: " + ex.Message;
        }
    }

    public event Action? CharacterChanged;

    /// <summary>Публикует изменения из мастерского листа только игроку, которому назначен этот герой.</summary>
    public void PublishCharacterSnapshot(Hero hero)
    {
        var host = _host;
        if (host == null || hero == null) return;

        var playerId = host.GetAssignedPlayerId(hero.Id);
        if (playerId == null) return;

        _ = PublishAsync();
        async System.Threading.Tasks.Task PublishAsync()
        {
            try
            {
                await host.PublishCharacterSnapshotAsync(playerId, CreatePlayerCharacter(hero));
            }
            catch (Exception ex)
            {
                Dispatcher.UIThread.Post(() =>
                    _status.Text = "Не удалось обновить лист игрока: " + ex.Message);
            }
        }
    }

    private static PlayerVisibleCharacter CreatePlayerCharacter(Hero hero) => new()
    {
        Id = hero.Id,
        Name = CleanPlayerText(hero.Name, 80),
        Race = CleanPlayerText(hero.Race, 80),
        Class = CleanPlayerText(hero.Class, 80),
        Subclass = CleanPlayerText(hero.Subclass, 80),
        Background = CleanPlayerText(hero.Background, 120),
        Level = CleanPlayerText(hero.Level, 8),
        ArmorClass = Math.Clamp(hero.Ac, 0, 50),
        CurrentHitPoints = Math.Clamp(hero.Hp, 0, 9999),
        MaximumHitPoints = Math.Clamp(hero.MaxHp, 0, 9999),
        TemporaryHitPoints = Math.Clamp(hero.TempHp, 0, 9999),
        Initiative = Math.Clamp(hero.Init, -20, 50),
        Speed = Math.Clamp(hero.Speed, 0, 200),
        Darkvision = Math.Clamp(hero.Darkvision, 0, 500),
        PassivePerception = Math.Clamp(hero.Pp, 0, 100),
        Strength = Math.Clamp(hero.Str, 1, 30),
        Dexterity = Math.Clamp(hero.Dex, 1, 30),
        Constitution = Math.Clamp(hero.Con, 1, 30),
        Intelligence = Math.Clamp(hero.Int, 1, 30),
        Wisdom = Math.Clamp(hero.Wis, 1, 30),
        Charisma = Math.Clamp(hero.Cha, 1, 30),
        SavingThrows = CleanPlayerText(hero.Saves, 256),
        Skills = CleanPlayerText(hero.Skills, 512),
        HitDice = CleanPlayerText(hero.HitDice, 24),
        HitDiceCurrent = Math.Clamp(hero.HitDiceCurrent, 0, 99),
        HitDiceMaximum = Math.Clamp(hero.HitDiceMax, 0, 99),
        SpellDifficultyClass = Math.Clamp(hero.SpellDc, 0, 50),
        SpellAttackBonus = Math.Clamp(hero.SpellAtk, -20, 50),
        SpellSlots = hero.Slots.Take(9).Select(v => Math.Clamp(v, 0, 20)).ToArray(),
        Attacks = CleanPlayerText(hero.Attacks, 4000),
        Spells = CleanPlayerText(hero.Spells, 6000),
        Equipment = CleanPlayerText(hero.Equipment, 6000),
        Currency = CleanPlayerText(hero.Currency, 1000),
        Features = CleanPlayerText(hero.Features, 6000),
        Feats = CleanPlayerText(hero.Feats, 4000),
        Allies = CleanPlayerText(hero.Allies, 3000),
        Goals = CleanPlayerText(hero.Goals, 3000),
        Notes = CleanPlayerText(hero.Notes, 6000),
        Traits = CleanPlayerText(hero.Traits, 3000)
    };

    private System.Threading.Tasks.Task<bool> ApplyPlayerCharacterUpdateAsync(
        SessionCharacterUpdateRequested request)
    {
        var completion = new System.Threading.Tasks.TaskCompletionSource<bool>(
            System.Threading.Tasks.TaskCreationOptions.RunContinuationsAsynchronously);

        Dispatcher.UIThread.Post(async () =>
        {
            try
            {
                var host = _host;
                if (host == null ||
                    !string.Equals(host.GetAssignedCharacterId(request.PlayerId), request.CharacterId, StringComparison.Ordinal))
                {
                    completion.TrySetResult(false);
                    return;
                }

                string? targetCampaignDir = null;
                var heroes = HeroStore.Load();
                var hero = heroes.FirstOrDefault(h => h.Id == request.CharacterId);
                if (hero == null)
                {
                    var indexedHero = HeroStore.LoadAll().FirstOrDefault(h => h.Id == request.CharacterId);
                    if (indexedHero?.CampaignDir == null)
                    {
                        completion.TrySetResult(false);
                        return;
                    }

                    targetCampaignDir = indexedHero.CampaignDir;
                    heroes = HeroStore.LoadFrom(targetCampaignDir);
                    hero = heroes.FirstOrDefault(h => h.Id == request.CharacterId);
                }
                if (hero == null) { completion.TrySetResult(false); return; }

                using var document = JsonDocument.Parse(request.ValueJson);
                if (document.RootElement.ValueKind != JsonValueKind.String)
                {
                    completion.TrySetResult(false);
                    return;
                }

                var value = CleanPlayerText(document.RootElement.GetString() ?? "", 6000);
                bool valid = true;

                switch (request.Field)
                {
                    case CharacterField.Name:
                        if (value.Length == 0) { completion.TrySetResult(false); return; }
                        hero.Name = value[..Math.Min(value.Length, 80)];
                        break;

                    case CharacterField.Appearance:
                        using (var fields = JsonDocument.Parse(value))
                        {
                            var root = fields.RootElement;
                            hero.Race = ReadString(root, "race", hero.Race, 80);
                            hero.Class = ReadString(root, "class", hero.Class, 80);
                            hero.Subclass = ReadString(root, "subclass", hero.Subclass, 80);
                        }
                        break;

                    case CharacterField.Personality:
                        hero.Traits = value;
                        break;

                    case CharacterField.Backstory:
                        using (var fields = JsonDocument.Parse(value))
                        {
                            var root = fields.RootElement;
                            hero.Background = ReadString(root, "background", hero.Background, 120);
                            hero.Goals = ReadString(root, "goals", hero.Goals, 3000);
                            hero.Allies = ReadString(root, "allies", hero.Allies, 3000);
                        }
                        break;

                    case CharacterField.AbilityScores:
                        using (var fields = JsonDocument.Parse(value))
                        {
                            var root = fields.RootElement;
                            var str = 0;
                            var dex = 0;
                            var con = 0;
                            var intel = 0;
                            var wis = 0;
                            var cha = 0;
                            valid = TryReadInt(root, "str", 1, 30, out str) &&
                                    TryReadInt(root, "dex", 1, 30, out dex) &&
                                    TryReadInt(root, "con", 1, 30, out con) &&
                                    TryReadInt(root, "int", 1, 30, out intel) &&
                                    TryReadInt(root, "wis", 1, 30, out wis) &&
                                    TryReadInt(root, "cha", 1, 30, out cha);
                            if (valid)
                            {
                                hero.Str = str;
                                hero.Dex = dex;
                                hero.Con = con;
                                hero.Int = intel;
                                hero.Wis = wis;
                                hero.Cha = cha;
                            }
                        }
                        break;

                    case CharacterField.SavingThrows:
                        hero.Saves = CleanPlayerText(value, 256);
                        break;

                    case CharacterField.Skills:
                        hero.Skills = CleanPlayerText(value, 512);
                        break;

                    case CharacterField.ArmorClass:
                        valid = int.TryParse(value, out var ac) && ac is >= 0 and <= 50;
                        if (valid) hero.Ac = ac;
                        break;

                    case CharacterField.HitPoints:
                        using (var fields = JsonDocument.Parse(value))
                        {
                            var root = fields.RootElement;
                            var hp = 0;
                            var maxHp = 0;
                            var tempHp = 0;
                            valid = TryReadInt(root, "hp", 0, 9999, out hp) &&
                                    TryReadInt(root, "maxHp", 0, 9999, out maxHp) &&
                                    TryReadInt(root, "tempHp", 0, 9999, out tempHp);
                            if (valid && maxHp >= hp)
                            {
                                hero.Hp = hp;
                                hero.MaxHp = maxHp;
                                hero.TempHp = tempHp;
                            }
                            else valid = false;
                        }
                        break;

                    case CharacterField.Level:
                        valid = int.TryParse(value, out var level) && level is >= 1 and <= 20;
                        if (valid) hero.Level = level.ToString();
                        break;

                    case CharacterField.Speed:
                        valid = int.TryParse(value, out var speed) && speed is >= 0 and <= 200;
                        if (valid) hero.Speed = speed;
                        break;

                    case CharacterField.Initiative:
                        valid = int.TryParse(value, out var initiative) && initiative is >= -20 and <= 50;
                        if (valid) hero.Init = initiative;
                        break;

                    case CharacterField.Darkvision:
                        valid = int.TryParse(value, out var darkvision) && darkvision is >= 0 and <= 500;
                        if (valid) hero.Darkvision = darkvision;
                        break;

                    case CharacterField.PassivePerception:
                        valid = int.TryParse(value, out var passivePerception) && passivePerception is >= 0 and <= 100;
                        if (valid) hero.Pp = passivePerception;
                        break;

                    case CharacterField.Spellcasting:
                        using (var fields = JsonDocument.Parse(value))
                        {
                            var root = fields.RootElement;
                            var spellDc = 0;
                            var spellAtk = 0;
                            JsonElement slots = default;
                            valid = TryReadInt(root, "dc", 0, 50, out spellDc) &&
                                    TryReadInt(root, "attack", -20, 50, out spellAtk) &&
                                    root.TryGetProperty("slots", out slots) &&
                                    slots.ValueKind == JsonValueKind.Array &&
                                    slots.GetArrayLength() == 9;
                            var parsedSlots = new List<int>();
                            if (valid)
                            {
                                foreach (var slot in slots.EnumerateArray())
                                {
                                    if (!slot.TryGetInt32(out var count) || count is < 0 or > 20)
                                    {
                                        valid = false;
                                        break;
                                    }
                                    parsedSlots.Add(count);
                                }
                            }
                            if (valid)
                            {
                                hero.SpellDc = spellDc;
                                hero.SpellAtk = spellAtk;
                                hero.Slots = parsedSlots;
                            }
                        }
                        break;

                    case CharacterField.HitDice:
                        using (var fields = JsonDocument.Parse(value))
                        {
                            var root = fields.RootElement;
                            hero.HitDice = ReadString(root, "die", hero.HitDice, 24);
                            var current = 0;
                            var maximum = 0;
                            valid = TryReadInt(root, "current", 0, 99, out current) &&
                                    TryReadInt(root, "maximum", 0, 99, out maximum) &&
                                    current <= maximum;
                            if (valid)
                            {
                                hero.HitDiceCurrent = current;
                                hero.HitDiceMax = maximum;
                            }
                        }
                        break;

                    case CharacterField.Inventory:
                        hero.Equipment = value;
                        break;

                    case CharacterField.Currency:
                        hero.Currency = CleanPlayerText(value, 1000);
                        break;

                    case CharacterField.Attacks:
                        hero.Attacks = value;
                        break;

                    case CharacterField.Features:
                        hero.Features = value;
                        break;

                    case CharacterField.Feats:
                        hero.Feats = value;
                        break;

                    case CharacterField.Spells:
                        hero.Spells = value;
                        break;

                    case CharacterField.Notes:
                        hero.Notes = value;
                        break;

                    default:
                        valid = false;
                        break;
                }

                if (!valid ||
                    !string.Equals(host.GetAssignedCharacterId(request.PlayerId), request.CharacterId, StringComparison.Ordinal))
                {
                    completion.TrySetResult(false);
                    return;
                }

                var saved = targetCampaignDir == null
                    ? HeroStore.TrySave(heroes)
                    : HeroStore.TrySaveFor(targetCampaignDir, heroes);
                if (!saved)
                {
                    completion.TrySetResult(false);
                    return;
                }

                if (!string.Equals(host.GetAssignedCharacterId(request.PlayerId), request.CharacterId, StringComparison.Ordinal))
                {
                    completion.TrySetResult(false);
                    return;
                }
                await host.PublishCharacterSnapshotAsync(request.PlayerId, CreatePlayerCharacter(hero));

                CharacterChanged?.Invoke();
                _recentChat.Add(request.PlayerName + " обновил лист «" + hero.Name + "»");
                while (_recentChat.Count > 500) _recentChat.RemoveAt(0);
                _chatLog.Text = string.Join(Environment.NewLine, _recentChat);
                _status.Text = "Лист «" + hero.Name + "» обновлён игроком " + request.PlayerName + ".";
                completion.TrySetResult(true);
            }
            catch
            {
                completion.TrySetResult(false);
            }
        });

        return completion.Task;
    }

    private static string ReadString(JsonElement root, string property, string fallback, int maxLength)
    {
        if (!root.TryGetProperty(property, out var value) || value.ValueKind != JsonValueKind.String)
            return fallback;
        return CleanPlayerText(value.GetString() ?? "", maxLength);
    }

    private static bool TryReadInt(JsonElement root, string property, int minimum, int maximum, out int result)
    {
        result = 0;
        if (!root.TryGetProperty(property, out var value)) return false;
        if (value.ValueKind == JsonValueKind.Number)
        {
            if (!value.TryGetInt32(out result)) return false;
        }
        else if (value.ValueKind == JsonValueKind.String)
        {
            if (!int.TryParse(value.GetString(), out result)) return false;
        }
        else return false;
        return result >= minimum && result <= maximum;
    }

    private static string CleanPlayerText(string value, int maxLength)
        => new string((value ?? "").Where(ch => !char.IsControl(ch) || ch == '\n' || ch == '\t')
            .Take(maxLength).ToArray()).Trim();

    private async System.Threading.Tasks.Task SendChatAsync()
    {
        var host = _host;
        if (host == null) return;
        var text = _chatInput.Text?.Trim() ?? "";
        if (text.Length == 0) return;

        try
        {
            var target = _chatTarget.SelectedItem as ChatTarget;
            if (target?.PlayerId == null)
                await host.BroadcastToPlayersAsync(text);
            else
                await host.SendPrivateMessageToPlayerAsync(target.PlayerId, text);

            _chatInput.Text = "";
        }
        catch (Exception ex)
        {
            _status.Text = "Не удалось отправить сообщение: " + ex.Message;
        }
    }

    private void OnChatReceived(SessionChatReceived message)
    {
        Dispatcher.UIThread.Post(() =>
        {
            var archive = GetChatArchive();
            if (archive != null && !archive.Append(message) && !_archiveWarningShown)
            {
                _archiveWarningShown = true;
                _status.Text = "Чат работает, но архив не удалось записать на диск. Проверь доступ к папке кампании.";
            }

            _recentChat.Add(FormatChatEntry(message.SenderName, message.Channel,
                message.RecipientName, message.Text, message.SentAt));
            while (_recentChat.Count > 500) _recentChat.RemoveAt(0);
            _chatLog.Text = _recentChat.Count == 0
                ? "Сообщения игроков будут отображаться здесь. Мастер видит и личные переписки."
                : string.Join(Environment.NewLine, _recentChat);
        });
    }

    private SessionChatArchive? GetChatArchive()
    {
        if (_chatArchive != null) return _chatArchive;
        try
        {
            var active = CampaignManager.Active;
            _chatArchive = new SessionChatArchive(
                AppPaths.Dir,
                active?.Id ?? "",
                CampaignManager.ActiveName);
            return _chatArchive;
        }
        catch
        {
            if (!_archiveWarningShown)
            {
                _archiveWarningShown = true;
                _status.Text = "Не удалось открыть архив чата в папке кампании.";
            }
            return null;
        }
    }

    private void LoadRecentChatFromArchive()
    {
        var archive = GetChatArchive();
        if (archive == null) return;

        _recentChat.Clear();
        _recentChat.AddRange(archive.LoadRecent(SessionChatArchive.DefaultRecentLimit)
            .Select(entry => FormatChatEntry(
                entry.SenderName, entry.Channel, entry.RecipientName, entry.Text, entry.SentAt)));
        _chatLog.Text = _recentChat.Count == 0
            ? "Архив пока пуст. Новые сообщения будут сохраняться автоматически."
            : string.Join(Environment.NewLine, _recentChat);
    }

    private void OpenChatArchive()
    {
        var archive = GetChatArchive();
        if (archive == null)
        {
            _status.Text = "Архив недоступен. Проверь папку данных кампании.";
            return;
        }

        if (_chatArchiveWindow != null)
        {
            _chatArchiveWindow.Activate();
            return;
        }

        var window = new ChatArchiveWindow(archive);
        _chatArchiveWindow = window;
        window.Closed += (_, _) =>
        {
            if (ReferenceEquals(_chatArchiveWindow, window))
                _chatArchiveWindow = null;
        };
        window.Show(this);
    }

    private static string FormatChatEntry(
        string senderName, string channel, string? recipientName, string text, DateTimeOffset sentAt)
    {
        var time = sentAt.ToLocalTime().ToString("HH:mm");
        var heading = channel == "private"
            ? $"{senderName} → {recipientName ?? "лично"} · личное"
            : senderName + " · общий";
        return $"{time}  {heading}: {text}";
    }

    private static Control Section(string text) => new TextBlock
    {
        Text = text,
        FontSize = 10.5,
        FontWeight = FontWeight.Bold,
        LetterSpacing = 1,
        Foreground = Pal.B("#8dabb5"),
        Margin = new Thickness(0, 4, 0, 0)
    };

    private static TextBlock Label(string text) => new()
    {
        Text = text,
        FontSize = 10,
        FontWeight = FontWeight.Bold,
        LetterSpacing = 0.8,
        Foreground = Pal.B("#82939d")
    };

    private static Border Card() => new()
    {
        Background = Pal.B("#1a2630"),
        BorderBrush = Pal.B("#2b3b46"),
        BorderThickness = new Thickness(1),
        CornerRadius = new CornerRadius(10),
        Padding = new Thickness(14)
    };

    private sealed class PlayerChoice
    {
        public PlayerChoice(string playerId, string name)
        {
            PlayerId = playerId;
            Name = name;
        }
        public string PlayerId { get; }
        public string Name { get; }
        public override string ToString() => Name;
    }

    private sealed class HeroChoice
    {
        public HeroChoice(string characterId, string name)
        {
            CharacterId = characterId;
            Name = name;
        }
        public string CharacterId { get; }
        public string Name { get; }
        public override string ToString() => Name;
    }

    private sealed class ChatTarget
    {
        public ChatTarget(string label, string? playerId)
        {
            Label = label;
            PlayerId = playerId;
        }
        public string Label { get; }
        public string? PlayerId { get; }
        public override string ToString() => Label;
    }

    private static Button MakeButton(string text, bool primary) => new()
    {
        Content = text,
        Padding = new Thickness(14, 8),
        CornerRadius = new CornerRadius(8),
        Background = Pal.B(primary ? "#248c7a" : "#263640"),
        Foreground = Pal.B("#f0f5f6"),
        BorderBrush = Pal.B(primary ? "#3aa995" : "#3b4e59"),
        BorderThickness = new Thickness(1),
        FontSize = 12.5,
        FontWeight = primary ? FontWeight.Bold : FontWeight.Normal
    };
}
