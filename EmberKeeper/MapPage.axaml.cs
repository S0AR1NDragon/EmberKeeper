using System;
using System.Collections.Generic;
using System.Linq;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Controls.Primitives;
using Avalonia.Controls.Templates;
using Avalonia.Input;
using Avalonia.Interactivity;
using Avalonia.Layout;
using Avalonia.Media;

namespace EmberKeeper;

public partial class MapPage : UserControl
{
    private MapBook _book;
    private MapDoc _doc;
    private MapView _view;
    private readonly List<string> _undo = new();
    private Avalonia.Threading.DispatcherTimer? _gridSaveTimer;
    public Action<string, string>? OpenSheet;
    public event Action<EmberKeeper.Networking.PlayerMapSnapshot?>? PlayerSnapshotChanged;
    public EmberKeeper.Networking.PlayerMapSnapshot? CurrentPlayerSnapshot
        => PlayerMapSnapshotFactory.Create(_doc);

    private bool _syncing;

    private static readonly string[] TokenColors = { "#d99b4a", "#7c2a2c", "#70a3a2", "#7fa66e", "#8a6fa8", "#8d7a66", "#c9a227" };

    public MapPage()
    {
        _book = MapStore.Load();
        _doc = _book.Maps[_book.Active];
        _view = new MapView(_doc) { DoubleClick = () => OpenQuickForSelected() };

        var testMap = Environment.GetEnvironmentVariable("EMBERKEEPER_TEST_CUSTOMMAP");
        if (!string.IsNullOrEmpty(testMap))
        {
            Avalonia.Threading.Dispatcher.UIThread.Post(() =>
            {
                try
                {
                    LoadCustomMap(testMap);
                    System.IO.File.WriteAllText(System.IO.Path.Combine(AppContext.BaseDirectory, "custommap.txt"),
                        "maps=" + _book.Maps.Count + "; active=" + _book.Active + "; name=" + _doc.Name + "; bg=" + (_doc.Background ?? "") + "; cols=" + _doc.Cols + "; rows=" + _doc.Rows);
                }
                catch (Exception ex)
                {
                    System.IO.File.WriteAllText(System.IO.Path.Combine(AppContext.BaseDirectory, "custommap.txt"), "ошибка: " + ex);
                }
            }, Avalonia.Threading.DispatcherPriority.Loaded);
        }

        var testEnc = Environment.GetEnvironmentVariable("EMBERKEEPER_TEST_ENC");
        if (!string.IsNullOrEmpty(testEnc))
        {
            Avalonia.Threading.Dispatcher.UIThread.Post(() =>
            {
                try
                {
                    var parts = testEnc.Split('|');
                    var cfg = new EncounterConfig
                    {
                        Difficulty = parts.Length > 0 ? parts[0] : "Средне",
                        Composition = parts.Length > 1 ? parts[1] : "Несколько средних",
                        Placement = parts.Length > 2 ? parts[2] : "Окружают",
                        Landscape = parts.Length > 3 ? parts[3] : "Лес",
                        CreateMap = parts.Length <= 4 || parts[4] != "0",
                    };
                    var res = RandomTables.Encounter(cfg);
                    var spec = res.Encounter!;
                    PlaceEncounter(spec);
                    var sb = new System.Text.StringBuilder();
                    sb.AppendLine("difficulty=" + spec.Difficulty + "; composition=" + spec.Composition + "; placement=" + spec.Placement + "; landscape=" + spec.Landscape);
                    sb.AppendLine("maps=" + _book.Maps.Count + "; active=" + _book.Active + "; tokens=" + _doc.Tokens.Count + "; background=" + (_doc.Background ?? ""));
                    int sum = 0; foreach (var g in spec.Groups) sum += g.Count;
                    sb.AppendLine("groups=" + spec.Groups.Count + "; enemies=" + sum);
                    foreach (var g in spec.Groups) sb.AppendLine($"  {g.Count}x {g.Name} hp={g.Hp} ac={g.Ac} cr={g.Cr} ed={g.Edition}");
                    var t = _doc.Tokens.LastOrDefault();
                    if (t != null) sb.AppendLine($"token: {t.Name} {t.Hp}/{t.MaxHp} ac={t.Ac} at {t.X},{t.Y}");
                    System.IO.File.WriteAllText(System.IO.Path.Combine(AppContext.BaseDirectory, "enc.txt"), sb.ToString());
                }
                catch (Exception ex)
                {
                    System.IO.File.WriteAllText(System.IO.Path.Combine(AppContext.BaseDirectory, "enc.txt"), "ошибка: " + ex);
                }
            }, Avalonia.Threading.DispatcherPriority.Loaded);
        }

        if (Environment.GetEnvironmentVariable("EMBERKEEPER_TEST_ADDBEST") == "1")
        {
            Avalonia.Threading.Dispatcher.UIThread.Post(() =>
            {
                try
                {
                    var testName = Environment.GetEnvironmentVariable("EMBERKEEPER_TEST_ADDBEST_NAME") ?? "Ааракокра аэромант";
                    var testEd = Environment.GetEnvironmentVariable("EMBERKEEPER_TEST_ADDBEST_ED") ?? "2024";
                    AddFromBestiary(testName, "4", "Элементаль", testEd);
                    var tok = _doc.Tokens.LastOrDefault();
                    System.IO.File.WriteAllText(System.IO.Path.Combine(AppContext.BaseDirectory, "addbest.txt"),
                        $"token={tok?.Name} hp={tok?.Hp}/{tok?.MaxHp} ac={tok?.Ac} init={tok?.Init} notes={tok?.Notes?.Replace("\n", " | ")}");
                }
                catch (Exception ex)
                {
                    System.IO.File.WriteAllText(System.IO.Path.Combine(AppContext.BaseDirectory, "addbest.txt"), "ошибка: " + ex.Message);
                }
            }, Avalonia.Threading.DispatcherPriority.Loaded);
        }
        InitializeComponent();

        if (Environment.GetEnvironmentVariable("EMBERKEEPER_TEST_PREVIEW") == "1")
        {
            Avalonia.Threading.Dispatcher.UIThread.Post(() =>
            {
                try
                {
                    var path = System.IO.Path.Combine(AppContext.BaseDirectory, "preview_test.png");
                    if (!System.IO.File.Exists(path)) path = "";
                    var bmp = string.IsNullOrEmpty(path) ? null : ImageCache.Get(path, 4000);
                    if (bmp != null)
                        new BackgroundPreviewDialog(path, ImageSize(path), _doc).Show();
                }
                catch { }
            }, Avalonia.Threading.DispatcherPriority.Loaded);
        }

        if (Environment.GetEnvironmentVariable("EMBERKEEPER_TEST_UNDO") == "1")
        {
            Avalonia.Threading.Dispatcher.UIThread.Post(() =>
            {
                try
                {
                    int before = _doc.Props.Count;
                    Snapshot();
                    _doc.Props.Add(new Prop { Name = "Тест отмены", X = 2, Y = 2, Cells = 1 });
                    UndoLast();
                    int after = _doc.Props.Count;
                    System.IO.File.WriteAllText(
                        System.IO.Path.Combine(AppContext.BaseDirectory, "undo_test.txt"),
                        $"props: {before} -> после отмены {after}; ok={before == after}");
                }
                catch (Exception ex)
                {
                    System.IO.File.WriteAllText(
                        System.IO.Path.Combine(AppContext.BaseDirectory, "undo_test.txt"), "ошибка: " + ex.Message);
                }
            }, Avalonia.Threading.DispatcherPriority.Loaded);
        }

        if (Environment.GetEnvironmentVariable("EMBERKEEPER_TEST_QUICK") == "1")
        {
            Avalonia.Threading.Dispatcher.UIThread.Post(() =>
            {
                try
                {
                    var heroes = HeroStore.Load();
                    var h = heroes.FirstOrDefault();
                    if (h == null)
                    {
                        h = new Hero { Id = "quick-hero", Name = "Тобиас Фибс", Race = "Полурослик", Class = "Плут", Level = "3", Hp = 21, MaxHp = 21, Ac = 15, Dex = 16 };
                        heroes.Add(h);
                        HeroStore.Save(heroes);
                    }
                    AddHero(h);
                    OpenQuickForSelected();
                }
                catch (Exception ex)
                {
                    System.IO.File.WriteAllText(System.IO.Path.Combine(AppContext.BaseDirectory, "quick_test.txt"), "ошибка: " + ex.Message);
                }
            }, Avalonia.Threading.DispatcherPriority.Loaded);
        }

        if (Environment.GetEnvironmentVariable("EMBERKEEPER_TEST_NPC") == "1")
        {
            Avalonia.Threading.Dispatcher.UIThread.Post(() =>
            {
                try
                {
                    var npc = new Npc { Name = "Кузнец Борин", Hp = 15, Ac = 12, Race = "Дварф", City = "Каменный Брод" };
                    AddNpc(npc);
                    int before = _doc.Tokens.Count;
                    npc.Hp = 7; npc.Ac = 14; npc.Name = "Кузнец Борин (ранен)";
                    TokenSync.SyncNpc(npc);
                    var tok = _doc.Tokens.FirstOrDefault(t => t.Ref == npc.Id);
                    System.IO.File.WriteAllText(System.IO.Path.Combine(AppContext.BaseDirectory, "npc_test.txt"),
                        $"tokens={_doc.Tokens.Count} before={before} tokenHp={tok?.Hp} tokenAc={tok?.Ac} tokenName={tok?.Name} selected={_view.Selected?.Name}");
                }
                catch (Exception ex)
                {
                    System.IO.File.WriteAllText(System.IO.Path.Combine(AppContext.BaseDirectory, "npc_test.txt"), "ошибка: " + ex.Message);
                }
            }, Avalonia.Threading.DispatcherPriority.Loaded);
        }

        if (Environment.GetEnvironmentVariable("EMBERKEEPER_TEST_MOVE") == "1")
        {
            Avalonia.Threading.Dispatcher.UIThread.Post(() =>
            {
                try
                {
                    void Snap(string name)
                    {
                        var v = _view;
                        int w = Math.Max(50, (int)v.Bounds.Width);
                        int h = Math.Max(50, (int)v.Bounds.Height);
                        var rtb = new Avalonia.Media.Imaging.RenderTargetBitmap(new Avalonia.PixelSize(w, h));
                        rtb.Render(v);
                        rtb.Save(System.IO.Path.Combine(AppContext.BaseDirectory, name));
                    }
                    // ждём, пока закончится автоподгонка вида
                    Avalonia.Threading.Dispatcher.UIThread.Post(() =>
                    {
                        try
                        {
                            Snap("move_before.png");
                            int oldCell = _doc.GridSize;
                            _doc.GridSize = 100;
                            _view.ResetVisionCache();
                            _view.InvalidateVisual();
                            Avalonia.Threading.Dispatcher.UIThread.Post(() =>
                            {
                                try
                                {
                                    Snap("move_after_grid100.png");
                                    _doc.GridSize = oldCell;
                                    _view.InvalidateVisual();
                                    Avalonia.Threading.Dispatcher.UIThread.Post(() =>
                                    {
                                        try
                                        {
                                            Snap("move_after_restore.png");
                                            System.IO.File.WriteAllText(System.IO.Path.Combine(AppContext.BaseDirectory, "move_test.txt"),
                                                $"cell {oldCell}->100->{_doc.GridSize}; bgScale={_doc.BgScale:F4}; cols={_doc.Cols}; zoom={_view.Zoom:F3}");
                                        }
                                        catch (Exception e3) { System.IO.File.WriteAllText(System.IO.Path.Combine(AppContext.BaseDirectory, "move_test.txt"), "e3 " + e3.Message); }
                                    }, Avalonia.Threading.DispatcherPriority.Background);
                                }
                                catch (Exception e2) { System.IO.File.WriteAllText(System.IO.Path.Combine(AppContext.BaseDirectory, "move_test.txt"), "e2 " + e2.Message); }
                            }, Avalonia.Threading.DispatcherPriority.Background);
                        }
                        catch (Exception e1) { System.IO.File.WriteAllText(System.IO.Path.Combine(AppContext.BaseDirectory, "move_test.txt"), "e1 " + e1.Message); }
                    }, Avalonia.Threading.DispatcherPriority.Background);
                }
                catch (Exception ex)
                {
                    System.IO.File.WriteAllText(System.IO.Path.Combine(AppContext.BaseDirectory, "move_test.txt"), "ошибка: " + ex.Message);
                }
            }, Avalonia.Threading.DispatcherPriority.Loaded);
        }

        if (Environment.GetEnvironmentVariable("EMBERKEEPER_TEST_GA") == "1")
        {
            Avalonia.Threading.Dispatcher.UIThread.Post(() =>
            {
                try
                {
                    _view.StartGridAdjust();
                    int before = _doc.GridSize;
                    double bg0 = _doc.BgScale;
                    var r = _view.GetAdjustRectScreen();
                    _view.BeginGridDrag(new Avalonia.Point(r.Right - 2, r.Bottom - 2));
                    _view.GridAdjustMove(new Avalonia.Point(r.Right + 58, r.Bottom + 58));
                    int during = _doc.GridSize;
                    _view.EndGridDrag();
                    int afterRelease = _doc.GridSize;
                    _view.CommitGridAdjust();
                    int afterCommit = _doc.GridSize;
                    double bg1 = _doc.BgScale;
                    System.IO.File.WriteAllText(System.IO.Path.Combine(AppContext.BaseDirectory, "ga_test.txt"),
                        $"before={before} during={during} afterRelease={afterRelease} afterCommit={afterCommit} bg={bg0:F4}->{bg1:F4} adjusting={_view.GridAdjusting}");
                }
                catch (Exception ex)
                {
                    System.IO.File.WriteAllText(System.IO.Path.Combine(AppContext.BaseDirectory, "ga_test.txt"), "ошибка: " + ex.Message);
                }
            }, Avalonia.Threading.DispatcherPriority.Loaded);
        }

        if (Environment.GetEnvironmentVariable("EMBERKEEPER_TEST_BIG") == "1")
        {
            Avalonia.Threading.Dispatcher.UIThread.Post(() =>
            {
                try
                {
                    _doc.Cols = 200;
                    _doc.Rows = 200;
                    _doc.GridSize = 16;
                    _doc.EnsureVision();
                    _view.InvalidateVisual();
                    var sw = System.Diagnostics.Stopwatch.StartNew();
                    Avalonia.Threading.Dispatcher.UIThread.Post(() =>
                    {
                        sw.Stop();
                        try
                        {
                            var (gc, gr) = _view.GridBounds();
                            System.IO.File.WriteAllText(
                                System.IO.Path.Combine(AppContext.BaseDirectory, "big_test.txt"),
                                $"frame={sw.ElapsedMilliseconds}ms; cells={_doc.Cols}x{_doc.Rows}; gridBounds={gc}x{gr}; zoom={_view.Zoom:F2}");
                        }
                        catch (Exception ex2)
                        {
                            System.IO.File.WriteAllText(System.IO.Path.Combine(AppContext.BaseDirectory, "big_test.txt"), "ошибка2: " + ex2.Message);
                        }
                    }, Avalonia.Threading.DispatcherPriority.Background);
                }
                catch (Exception ex)
                {
                    System.IO.File.WriteAllText(System.IO.Path.Combine(AppContext.BaseDirectory, "big_test.txt"), "ошибка: " + ex.Message);
                }
            }, Avalonia.Threading.DispatcherPriority.Loaded);
        }

        if (Environment.GetEnvironmentVariable("EMBERKEEPER_TEST_GRIDDLG") == "1")
        {
            Avalonia.Threading.Dispatcher.UIThread.Post(() =>
            {
                try { new GridSetupDialog(_doc).Show(); } catch { }
            }, Avalonia.Threading.DispatcherPriority.Loaded);
        }

        if (Environment.GetEnvironmentVariable("EMBERKEEPER_TEST_CELL") == "1")
        {
            Avalonia.Threading.Dispatcher.UIThread.Post(() =>
            {
                try
                {
                    Avalonia.Threading.Dispatcher.UIThread.Post(() =>
                    {
                    double z1 = _view.Zoom;
                    int c1 = _doc.Cols;
                    SldGridPx.Value = 80;
                    Avalonia.Threading.Dispatcher.UIThread.Post(() =>
                    {
                        double z2 = _view.Zoom;
                        System.IO.File.WriteAllText(
                            System.IO.Path.Combine(AppContext.BaseDirectory, "cell_test.txt"),
                            $"zoom: {z1:F3} -> {z2:F3}; cols: {c1} -> {_doc.Cols}; cell={_doc.GridSize}");
                    }, Avalonia.Threading.DispatcherPriority.Background);
                    }, Avalonia.Threading.DispatcherPriority.Background);
                }
                catch (Exception ex)
                {
                    System.IO.File.WriteAllText(
                        System.IO.Path.Combine(AppContext.BaseDirectory, "cell_test.txt"), "ошибка: " + ex.Message);
                }
            }, Avalonia.Threading.DispatcherPriority.Loaded);
        }

        if (Environment.GetEnvironmentVariable("EMBERKEEPER_TEST_SYNC") == "1")
        {
            Avalonia.Threading.Dispatcher.UIThread.Post(() =>
            {
                try
                {
                    var heroes = HeroStore.Load();
                    var h = heroes.FirstOrDefault();
                    if (h == null)
                    {
                        h = new Hero { Id = "test-hero-1", Name = "Ивар", Race = "Человек", Class = "Воин", Level = "5", Hp = 39, MaxHp = 39, Ac = 18, Str = 17, Dex = 13, Con = 16, Int = 10, Wis = 12, Cha = 8 };
                        heroes.Add(h);
                    }
                    h.Darkvision = 60;
                    HeroStore.Save(heroes);
                    TokenSync.SyncHero(h);
                    _view.InvalidateVisual();
                    var tok = _doc.Tokens.FirstOrDefault(t => t.Type == "player");
                    System.IO.File.WriteAllText(
                        System.IO.Path.Combine(AppContext.BaseDirectory, "sync_test.txt"),
                        $"hero={h.Name} darkvision={h.Darkvision}; token VisionFt={(tok?.VisionFt ?? -1)}; tokens={_doc.Tokens.Count}");
                }
                catch (Exception ex)
                {
                    System.IO.File.WriteAllText(
                        System.IO.Path.Combine(AppContext.BaseDirectory, "sync_test.txt"), "ошибка: " + ex.Message);
                }
            }, Avalonia.Threading.DispatcherPriority.Loaded);
        }

        if (Environment.GetEnvironmentVariable("EMBERKEEPER_TEST_CALIB") == "1")
        {
            Avalonia.Threading.Dispatcher.UIThread.Post(() =>
            {
                try
                {
                    double z = Math.Max(0.2, _view.Zoom);
                    var a = new Avalonia.Point(300, 300);
                    var b = new Avalonia.Point(300 + 64 * z, 300);
                    ApplyCalibration(a, b);
                    System.IO.File.WriteAllText(
                        System.IO.Path.Combine(AppContext.BaseDirectory, "calib_test.txt"),
                        $"cell={_doc.GridSize} cols={_doc.Cols} rows={_doc.Rows} offX={_doc.GridOffX:F2} offY={_doc.GridOffY:F2} zoom={z:F2}");
                }
                catch (Exception ex)
                {
                    System.IO.File.WriteAllText(
                        System.IO.Path.Combine(AppContext.BaseDirectory, "calib_test.txt"), "ошибка: " + ex.Message);
                }
            }, Avalonia.Threading.DispatcherPriority.Loaded);
        }

        if (Environment.GetEnvironmentVariable("EMBERKEEPER_TEST_PROP") == "1")
        {
            Avalonia.Threading.Dispatcher.UIThread.Post(() =>
            {
                try
                {
                    var pr = _doc.Props.FirstOrDefault();
                    if (pr != null)
                    {
                        _view.SelectedProp = pr;
                        SyncProp();
                        _view.InvalidateVisual();
                    }
                }
                catch { }
            }, Avalonia.Threading.DispatcherPriority.Loaded);
        }

        if (Environment.GetEnvironmentVariable("EMBERKEEPER_TEST_FLOW") == "1")
        {
            Avalonia.Threading.Dispatcher.UIThread.Post(() =>
            {
                try
                {
                    var hero = new Hero
                    {
                        Name = "Ивар",
                        Race = "Человек",
                        Class = "Воин",
                        Level = "1",
                        Hp = 12,
                        MaxHp = 12,
                        Ac = 16,
                        Darkvision = 0,
                    };
                    AddHero(hero);

                    var order = _doc.Tokens.Select(t => new Combatant
                    {
                        Name = t.Name,
                        Init = t.Init == 0 ? 14 : t.Init,
                        Hp = t.Hp,
                        MaxHp = t.MaxHp,
                        Ac = t.Ac,
                        IsPc = t.Type == "player",
                    }).OrderByDescending(c => c.Init).ToList();
                    BattleState.Set(order, 0, 2);
                    _view.ActiveName = BattleState.CurrentName;
                    _view.InvalidateVisual();
                    OpenPlayerWindow();
                    System.IO.File.WriteAllText(
                        System.IO.Path.Combine(AppContext.BaseDirectory, "flow_test.txt"),
                        $"токенов: {_doc.Tokens.Count}; бойцов: {BattleState.Order.Count}; активный: {BattleState.CurrentName}");
                }
                catch (Exception ex)
                {
                    System.IO.File.WriteAllText(
                        System.IO.Path.Combine(AppContext.BaseDirectory, "flow_test.txt"), "ошибка: " + ex.Message);
                }
            }, Avalonia.Threading.DispatcherPriority.Loaded);
        }

        if (Environment.GetEnvironmentVariable("EMBERKEEPER_TEST_BATTLE") == "1")
        {
            Avalonia.Threading.Dispatcher.UIThread.Post(() =>
            {
                try
                {
                    var order = _doc.Tokens.Select(t => new Combatant
                    {
                        Name = t.Name,
                        Init = t.Init,
                        Hp = t.Hp,
                        MaxHp = t.MaxHp,
                        Ac = t.Ac,
                        IsPc = t.Type == "player",
                    }).OrderByDescending(c => c.Init).ToList();
                    BattleState.Set(order, 1, 3);
                    _view.ActiveName = BattleState.CurrentName;
                    _view.InvalidateVisual();
                    OpenPlayerWindow();
                }
                catch { }
            }, Avalonia.Threading.DispatcherPriority.Loaded);
        }

        CbProp.ItemsSource = new[] { "Сундук", "Дверь", "Лодка", "Костёр", "Статуя", "Дерево", "Кровать", "Гроб", "Метка «!»", "Метка «?»" };
        CbProp.SelectedIndex = 0;

        if (Environment.GetEnvironmentVariable("EMBERKEEPER_MAP_PLAYER") == "1")
        {
            Avalonia.Threading.Dispatcher.UIThread.Post(() =>
            {
                try { OpenPlayerWindow(); } catch { }
            }, Avalonia.Threading.DispatcherPriority.Loaded);
        }
        Live.AttachDoc(_doc);
        _view.Save = SaveAll;
        _view.BeforeChange = Snapshot;
        _view.Undo = UndoLast;
        _view.PropPicked = SyncProp;
        _view.TemplatePicked = SyncTemplate;
        _view.Calibrated = ApplyCalibration;
        TokenSync.TokensUpdated += () =>
        {
            _view.InvalidateVisual();
            Sync();
        };
        _view.Changed += Sync;
        BattleState.Changed += OnBattleChanged;
        OnBattleChanged();

        BuildColorPalette();
        EnsureBgScale();
        RefreshLocations();
        Host.Content = _view;
        Loaded += (_, _) => _view.ResetView(_view.Bounds.Width, _view.Bounds.Height);
        Sync();
        SaveAll();
    }

    /// <summary>Снимок текущей карты для отмены (Ctrl+Z).</summary>
    private void Snapshot()
    {
        try
        {
            _undo.Add(System.Text.Json.JsonSerializer.Serialize(_doc));
            while (_undo.Count > 40) _undo.RemoveAt(0);
        }
        catch { }
    }

    private void UndoLast()
    {
        if (_undo.Count == 0) return;
        var json = _undo[^1];
        _undo.RemoveAt(_undo.Count - 1);
        try
        {
            var d = System.Text.Json.JsonSerializer.Deserialize<MapDoc>(json);
            if (d == null) return;
            _doc.Cols = d.Cols;
            _doc.Rows = d.Rows;
            _doc.GridSize = d.GridSize;
            _doc.FeetPerCell = d.FeetPerCell;
            _doc.Tokens = d.Tokens ?? new List<Token>();
            _doc.Walls = d.Walls ?? new List<Wall>();
            _doc.Props = d.Props ?? new List<Prop>();
            _doc.Templates = d.Templates ?? new List<Template>();
            _doc.Fog = d.Fog ?? new List<bool>();
            _doc.Explored = d.Explored ?? new List<bool>();
            _doc.GridVisible = d.GridVisible;
            _doc.Snap = d.Snap;
            _doc.GridShape = d.GridShape;
            _doc.GridOffX = d.GridOffX;
            _doc.GridOffY = d.GridOffY;
            _doc.FogOn = d.FogOn;
            _doc.VisionMode = d.VisionMode;
            _doc.Background = d.Background;
            _doc.EnsureVision();
            _view.SetSelected(null);
            SaveAll();
            Sync();
            _view.InvalidateVisual();
        }
        catch { }
    }

    private void SaveAll()
    {
        MapStore.Save(_book);
        Live.RaiseMapChanged();
        try { PlayerSnapshotChanged?.Invoke(PlayerMapSnapshotFactory.Create(_doc)); } catch { }
    }

    private void OnBattleChanged()
    {
        if (_view == null) return;
        _view.ActiveName = BattleState.CurrentName;
        _view.InvalidateVisual();
    }

    /* ---------------- палитра цветов токена ---------------- */

    private void BuildColorPalette()
    {
        ColorHost.Children.Clear();
        foreach (var c in TokenColors)
        {
            var hex = c;
            var b = new Button
            {
                Width = 26, Height = 26,
                Margin = new Thickness(0, 0, 6, 6),
                CornerRadius = new CornerRadius(13),
                Background = new SolidColorBrush(Color.Parse(hex)),
                BorderBrush = new SolidColorBrush(Color.Parse("#4a3728")),
                BorderThickness = new Thickness(1),
            };
            b.Click += (_, _) =>
            {
                if (_view.Selected == null) return;
                _view.Selected.Color = hex;
                SaveAll();
                _view.InvalidateVisual();
            };
            ColorHost.Children.Add(b);
        }
    }

    /* ---------------- локации ---------------- */

    private void RefreshLocations()
    {
        _syncing = true;
        LocCombo.ItemsSource = _book.Maps.Select(m => m.Name).ToList();
        LocCombo.SelectedIndex = _book.Active;
        _syncing = false;
    }

    private void BindMap(MapDoc doc)
    {
        if (_view != null) _view.Changed -= Sync;

        _doc = doc;
        var tool = _view?.Tool ?? "select";
        var tpl = _view?.TplKind ?? "circle";
        var prop = _view?.PropIcon ?? "box";

        var view = new MapView(doc) { DoubleClick = () => OpenQuickForSelected() };
        view.Save = SaveAll;
        view.BeforeChange = Snapshot;
        view.Undo = UndoLast;
        view.PropPicked = SyncProp;
        view.TemplatePicked = SyncTemplate;
        view.Calibrated = ApplyCalibration;
        view.FogBrush = Math.Clamp((int)(EdFogBrush?.Value ?? 1), 1, 6);
        view.Changed += Sync;
        view.Tool = tool;
        view.TplKind = tpl;
        view.PropIcon = prop;

        Live.AttachDoc(doc);
        _view = view;
        Host.Content = view;
        view.ResetView(Math.Max(200, view.Bounds.Width), Math.Max(200, view.Bounds.Height));
        view.ActiveName = BattleState.CurrentName;
        Sync();
        view.InvalidateVisual();
    }

    private void OnLocationChanged(object? sender, SelectionChangedEventArgs e)
    {
        if (_syncing || LocCombo.SelectedIndex < 0) return;
        if (LocCombo.SelectedIndex == _book.Active && _view != null) return;

        SaveAll();
        _book.Active = LocCombo.SelectedIndex;
        BindMap(_book.Maps[_book.Active]);
        SaveAll();
    }

    private void OnAddLocation(object? sender, RoutedEventArgs e)
    {
        SaveAll();
        var doc = MapStore.NewMap("Локация " + (_book.Maps.Count + 1));
        _book.Maps.Add(doc);
        _book.Active = _book.Maps.Count - 1;
        RefreshLocations();
        BindMap(doc);
        SaveAll();
    }

    private async void OnDeleteLocation(object? sender, RoutedEventArgs e)
    {
        if (_book.Maps.Count <= 1) { Notify("Нельзя удалить последнюю локацию."); return; }
        if (!await Confirm($"Удалить локацию «{_doc.Name}»?")) return;

        _book.Maps.RemoveAt(_book.Active);
        if (_book.Active >= _book.Maps.Count) _book.Active = _book.Maps.Count - 1;
        RefreshLocations();
        BindMap(_book.Maps[_book.Active]);
        SaveAll();
    }

    private async void OnRenameLocation(object? sender, RoutedEventArgs e)
    {
        var owner = TopLevel.GetTopLevel(this) as Window;
        var name = await Prompt("Название локации", _doc.Name, owner);
        if (string.IsNullOrWhiteSpace(name)) return;
        _doc.Name = name.Trim();
        RefreshLocations();
        SaveAll();
    }

    /* ---------------- синхронизация панели ---------------- */

    /// <summary>Зафиксировать масштаб фона для старых карт.</summary>
    private void EnsureBgScale()
    {
        try
        {
            if (string.IsNullOrEmpty(_doc.Background) || _doc.BgScale > 0.0001) return;
            if (!System.IO.File.Exists(_doc.Background)) return;
            var sz = ImageSize(_doc.Background);
            if (sz.Width <= 0) return;
            _doc.BgScale = Math.Max(0.01, _doc.Cols * (double)_doc.GridSize / sz.Width);
            SaveAll();
        }
        catch { }
    }

    private void Sync()
    {
        EnsureBgScale();
        _syncing = true;
        var sel = _view.Selected;

        TokenList.ItemsSource = _doc.Tokens.ToList();
        TokenList.ItemTemplate = new FuncDataTemplate<Token>((t, _) =>
        {
            var grid = new Grid { ColumnDefinitions = new ColumnDefinitions("Auto,*,Auto"), Margin = new Thickness(8, 6) };
            var dot = new Border
            {
                Width = 14, Height = 14, CornerRadius = new CornerRadius(7),
                Background = new SolidColorBrush(Color.Parse(t.Color)),
                Margin = new Thickness(0, 0, 8, 0),
                VerticalAlignment = VerticalAlignment.Center,
            };
            grid.Children.Add(dot);

            var info = new StackPanel { Spacing = 1, VerticalAlignment = VerticalAlignment.Center };
            info.Children.Add(new TextBlock { Text = t.Name, FontSize = 12.5, FontWeight = FontWeight.SemiBold, Foreground = Pal.B("#f6e7cf") });
            info.Children.Add(new TextBlock { Text = $"{t.Hp}/{t.MaxHp} · {TypeLabel(t.Type)}", FontSize = 10.5, Foreground = Pal.B("#9c8b78") });
            Grid.SetColumn(info, 1);
            grid.Children.Add(info);

            var hp = new TextBlock { Text = t.Hp.ToString(), FontSize = 11, Foreground = Pal.B("#c8b49b"), VerticalAlignment = VerticalAlignment.Center };
            Grid.SetColumn(hp, 2);
            grid.Children.Add(hp);
            return grid;
        }, true);

        // карта
        if (SldGridPx != null) { SldGridPx.Value = _doc.GridSize; GridPxText.Text = _doc.GridSize.ToString(); }
        EdFeet.Value = _doc.FeetPerCell;
        EdGridType.SelectedIndex = _doc.GridShape == "hex" ? 1 : 0;
        CbGridVisible.IsChecked = _doc.GridVisible;
        CbSnap.IsChecked = _doc.Snap;
        CbFog.IsChecked = _doc.FogOn;
        CbVisionMode.IsChecked = _doc.VisionMode;
        if (CbLayerWalls != null)
        {
            CbLayerWalls.IsChecked = _doc.ShowWalls;
            CbLayerProps.IsChecked = _doc.ShowProps;
            CbLayerTemplates.IsChecked = _doc.ShowTemplates;
            CbLayerTokens.IsChecked = _doc.ShowTokens;
        }
        EdGridOffX.Value = (decimal)_doc.GridOffX;
        EdGridOffY.Value = (decimal)_doc.GridOffY;

        // токен
        if (sel != null)
        {
            EdName.Text = sel.Name;
            EdSize.Value = sel.Cells;
            EdHp.Value = Math.Clamp(sel.Hp, -999, 9999);
            EdMaxHp.Value = Math.Clamp(Math.Max(sel.MaxHp, 1), 1, 9999);
            CbAura.IsChecked = sel.AuraOn;
            EdAuraFt.Value = Math.Clamp((int)Math.Round(sel.AuraFt), 5, 200);
            CbLight.IsChecked = sel.LightOn;
            EdLightFt.Value = Math.Clamp((int)Math.Round(sel.LightFt), 5, 200);
            EdVisionFt.Value = (decimal)Math.Clamp(sel.VisionFt, 0, 300);
            CbHidden.IsChecked = sel.Hidden;
            EdType.SelectedIndex = sel.Type switch { "player" => 0, "npc" => 1, _ => 2 };
            EdName.IsEnabled = true;
            EdSize.IsEnabled = true;
            EdHp.IsEnabled = true;
            EdMaxHp.IsEnabled = true;
            CbAura.IsEnabled = true;
            EdAuraFt.IsEnabled = true;
            CbLight.IsEnabled = true;
            EdLightFt.IsEnabled = true;
            EdVisionFt.IsEnabled = true;
            CbHidden.IsEnabled = true;
            EdType.IsEnabled = true;
            UpdateOpenButton();
        }
        else
        {
            EdName.IsEnabled = false;
            EdSize.IsEnabled = false;
            EdHp.IsEnabled = false;
            EdMaxHp.IsEnabled = false;
            CbAura.IsEnabled = false;
            EdAuraFt.IsEnabled = false;
            CbLight.IsEnabled = false;
            EdLightFt.IsEnabled = false;
            EdVisionFt.IsEnabled = false;
            CbHidden.IsEnabled = false;
            EdType.IsEnabled = false;
            OpenBtn.Content = "Выберите токен";
        }
        _syncing = false;
    }

    private static string TypeLabel(string t) => t switch { "player" => "игрок", "npc" => "НПС", _ => "моб" };

    private void UpdateOpenButton()
    {
        var t = _view.Selected;
        if (t == null) { OpenBtn.Content = "Выберите токен"; return; }
        OpenBtn.Content = t.Type switch
        {
            "player" => "Открыть лист героя",
            "npc" => "Открыть лист НПС",
            _ => "Открыть бестиарий",
        };
    }

    /* ---------------- свойства токена ---------------- */

    private void OnNameChanged(object? sender, TextChangedEventArgs e)
    {
        if (_syncing || _view.Selected == null) return;
        _view.Selected.Name = EdName.Text ?? "";
        SaveAll();
        _view.InvalidateVisual();
        RefreshList();
    }

    private void OnSizeChanged(object? sender, NumericUpDownValueChangedEventArgs e)
    {
        if (_syncing || _view.Selected == null) return;
        _view.Selected.Cells = (int)(EdSize.Value ?? 1);
        SaveAll();
        _view.InvalidateVisual();
        RefreshList();
    }

    private void OnHpChanged(object? sender, NumericUpDownValueChangedEventArgs e)
    {
        if (_syncing || _view.Selected == null) return;
        _view.Selected.Hp = (int)(EdHp.Value ?? 0);
        SaveAll();
        RefreshList();
    }

    private void OnMaxHpChanged(object? sender, NumericUpDownValueChangedEventArgs e)
    {
        if (_syncing || _view.Selected == null) return;
        _view.Selected.MaxHp = (int)(EdMaxHp.Value ?? 1);
        SaveAll();
        RefreshList();
    }

    private void OnAuraChanged(object? sender, RoutedEventArgs e)
    {
        if (_syncing || _view.Selected == null) return;
        _view.Selected.AuraOn = CbAura.IsChecked == true;
        SaveAll();
        _view.InvalidateVisual();
    }

    private void OnAuraFtChanged(object? sender, NumericUpDownValueChangedEventArgs e)
    {
        if (_syncing || _view.Selected == null) return;
        _view.Selected.AuraFt = (double)(EdAuraFt.Value ?? 10);
        SaveAll();
        _view.InvalidateVisual();
    }

    private void OnLightChanged(object? sender, RoutedEventArgs e)
    {
        if (_syncing || _view.Selected == null) return;
        _view.Selected.LightOn = CbLight.IsChecked == true;
        SaveAll();
        _view.InvalidateVisual();
    }

    private void OnVisionFtChanged(object? sender, NumericUpDownValueChangedEventArgs e)
    {
        if (_syncing || _view.Selected == null) return;
        _view.Selected.VisionFt = Math.Max(0, (double)(EdVisionFt.Value ?? 0));
        SaveAll();
    }

    private void OnRevealAll(object? sender, RoutedEventArgs e)
    {
        for (int c = 0; c < _doc.Cols; c++)
            for (int r = 0; r < _doc.Rows; r++) _doc.SetFog(c, r, true);
        SaveAll();
        _view.InvalidateVisual();
    }

    private void OnHideAll(object? sender, RoutedEventArgs e)
    {
        for (int c = 0; c < _doc.Cols; c++)
            for (int r = 0; r < _doc.Rows; r++) _doc.SetFog(c, r, false);
        _doc.ClearExplored();
        SaveAll();
        _view.InvalidateVisual();
    }

    private void OnLightFtChanged(object? sender, NumericUpDownValueChangedEventArgs e)
    {
        if (_syncing || _view.Selected == null) return;
        _view.Selected.LightFt = (double)(EdLightFt.Value ?? 30);
        SaveAll();
        _view.InvalidateVisual();
    }

    private void OnHiddenChanged(object? sender, RoutedEventArgs e)
    {
        if (_syncing || _view.Selected == null) return;
        _view.Selected.Hidden = CbHidden.IsChecked == true;
        SaveAll();
    }

    private void OnTypeChanged(object? sender, SelectionChangedEventArgs e)
    {
        if (_syncing || _view.Selected == null || EdType.SelectedItem is not ComboBoxItem it) return;
        _view.Selected.Type = it.Tag?.ToString() ?? "mob";
        SaveAll();
        UpdateOpenButton();
        RefreshList();
    }

    /* ---------------- настройки карты ---------------- */

    private void OnGridSliderChanged(object? sender, RangeBaseValueChangedEventArgs e)
    {
        if (_syncing) return;
        _doc.GridSize = (int)Math.Round(SldGridPx.Value);
        if (GridPxText != null) GridPxText.Text = _doc.GridSize.ToString();
        _view?.ResetVisionCache();
        // сохраняем не на каждый тик, а через 350 мс после остановки ползунка
        _gridSaveTimer ??= new Avalonia.Threading.DispatcherTimer { Interval = TimeSpan.FromMilliseconds(350) };
        _gridSaveTimer.Stop();
        _gridSaveTimer.Tick -= GridSaveTick;
        _gridSaveTimer.Tick += GridSaveTick;
        _gridSaveTimer.Start();
        _view?.InvalidateVisual();
    }

    private void GridSaveTick(object? sender, EventArgs e)
    {
        _gridSaveTimer?.Stop();
        SaveAll();
    }

    private void OnManualGrid(object? sender, RoutedEventArgs e)
    {
        if (_view.GridAdjusting)
        {
            OnGridAdjustDone(sender, e);
            return;
        }
        _view.StartGridAdjust();
        if (GridAdjustActions != null) GridAdjustActions.IsVisible = true;
        if (BtnManualGrid != null) BtnManualGrid.Content = "Подгонка включена — тяните клетку";
    }

    private void OnGridAdjustDone(object? sender, RoutedEventArgs e)
    {
        _view.CommitGridAdjust();
        if (GridAdjustActions != null) GridAdjustActions.IsVisible = false;
        if (BtnManualGrid != null) BtnManualGrid.Content = "Настроить вручную (мышью)";
        SaveAll();
        Sync();
        _view.InvalidateVisual();
    }

    private void OnGridAdjustCancel(object? sender, RoutedEventArgs e)
    {
        _view.StopGridAdjust(true);
        if (GridAdjustActions != null) GridAdjustActions.IsVisible = false;
        if (BtnManualGrid != null) BtnManualGrid.Content = "Настроить вручную (мышью)";
        Sync();
        _view.InvalidateVisual();
    }

    private async void OnManualGridDialog(object? sender, RoutedEventArgs e)
    {
        var owner = TopLevel.GetTopLevel(this) as Window;
        var dlg = new GridSetupDialog(_doc);
        bool ok = owner != null ? await dlg.ShowDialog<bool>(owner) : false;
        if (!ok) return;

        _doc.GridSize = Math.Clamp(dlg.CellPx, 16, 300);
        _doc.GridOffX = dlg.OffX;
        _doc.GridOffY = dlg.OffY;
        if (dlg.FitToImage) FitCellsToBackground();
        else
        {
            int cols = Math.Clamp(dlg.Cols, 3, 200);
            int rows = Math.Clamp(dlg.Rows, 3, 200);
            if (cols * rows > 40000) rows = Math.Max(3, 40000 / cols);
            _doc.Cols = cols;
            _doc.Rows = rows;
            _doc.EnsureVision();
        }
        _view?.ResetVisionCache();
        SaveAll();
        Sync();
        _view?.InvalidateVisual();
    }

    private void OnGridPxChanged(object? sender, NumericUpDownValueChangedEventArgs e)
    {
        if (_syncing) return;
        if (_syncing) return;
        _doc.GridSize = (int)Math.Round(SldGridPx.Value);
        FitCellsToBackground();
        SaveAll();
        _view.InvalidateVisual();
    }

    private void OnFeetChanged(object? sender, NumericUpDownValueChangedEventArgs e)
    {
        if (_syncing) return;
        _doc.FeetPerCell = (int)(EdFeet.Value ?? 5);
        SaveAll();
        _view.InvalidateVisual();
    }

    private void OnGridTypeChanged(object? sender, SelectionChangedEventArgs e)
    {
        if (_syncing || sender is not ComboBox cb || cb.SelectedItem is not ComboBoxItem it) return;
        _doc.GridShape = it.Tag?.ToString() ?? "square";
        SaveAll();
        _view.InvalidateVisual();
    }

    private void OnGridVisibleChanged(object? sender, RoutedEventArgs e)
    {
        if (_syncing) return;
        _doc.GridVisible = CbGridVisible.IsChecked == true;
        SaveAll();
        _view.InvalidateVisual();
    }

    private void OnSnapChanged(object? sender, RoutedEventArgs e)
    {
        if (_syncing) return;
        _doc.Snap = CbSnap.IsChecked == true;
        SaveAll();
    }

    private void OnFogChanged(object? sender, RoutedEventArgs e)
    {
        if (_syncing) return;
        _doc.FogOn = CbFog.IsChecked == true;
        SaveAll();
        _view.InvalidateVisual();
    }

    /* ---------------- инструменты ---------------- */

    /// <summary>Обновить панель предмета.</summary>
    /// <summary>Обновить панель шаблона.</summary>
    private void SyncTemplate()
    {
        var tp = _view?.SelectedTemplate;
        bool has = tp != null;
        if (TplName != null)
            TplName.Text = has
                ? (tp!.Kind switch { "cone" => "Конус", "line" => "Линия", "square" => "Квадрат", _ => "Круг" })
                  + $" · {tp.SizeFt:F0} фт"
                : "Выберите шаблон на карте";
        if (CbTplAlways != null)
        {
            _syncing = true;
            CbTplAlways.IsChecked = has && tp!.AlwaysVisible;
            CbTplHidden.IsChecked = has && tp!.Hidden;
            _syncing = false;
            CbTplAlways.IsEnabled = has;
            CbTplHidden.IsEnabled = has;
        }
        if (BtnDeleteTpl != null) BtnDeleteTpl.IsEnabled = has;
    }

    private void OnTplFlagsToggled(object? sender, RoutedEventArgs e)
    {
        if (_syncing) return;
        var tp = _view?.SelectedTemplate;
        if (tp == null) return;
        tp.AlwaysVisible = CbTplAlways.IsChecked == true;
        tp.Hidden = CbTplHidden.IsChecked == true;
        SaveAll();
        _view!.InvalidateVisual();
    }

    private void OnDeleteTpl(object? sender, RoutedEventArgs e)
    {
        var tp = _view?.SelectedTemplate;
        if (tp == null) return;
        _doc.Templates.Remove(tp);
        _view!.SelectedTemplate = null;
        SyncTemplate();
        SaveAll();
        _view!.InvalidateVisual();
    }

    private void SyncProp()
    {
        var pr = _view?.SelectedProp;
        bool has = pr != null;
        if (PropName != null) PropName.Text = has ? pr!.Name : "Выберите предмет на карте";
        if (CbPropAlways != null)
        {
            _syncing = true;
            CbPropAlways.IsChecked = has && pr!.AlwaysVisible;
            CbPropHidden.IsChecked = has && pr!.Hidden;
            _syncing = false;
            CbPropAlways.IsEnabled = has;
            CbPropHidden.IsEnabled = has;
        }
        if (BtnDeleteProp != null) BtnDeleteProp.IsEnabled = has;
    }

    private void OnPropFlagsToggled(object? sender, RoutedEventArgs e)
    {
        if (_syncing) return;
        var pr = _view?.SelectedProp;
        if (pr == null) return;
        pr.AlwaysVisible = CbPropAlways.IsChecked == true;
        pr.Hidden = CbPropHidden.IsChecked == true;
        SaveAll();
        _view!.InvalidateVisual();
    }

    private void OnDeleteProp(object? sender, RoutedEventArgs e)
    {
        var pr = _view?.SelectedProp;
        if (pr == null) return;
        _doc.Props.Remove(pr);
        _view!.SelectedProp = null;
        SyncProp();
        SaveAll();
        _view!.InvalidateVisual();
    }

    private void OnPropPick(object? sender, SelectionChangedEventArgs e)
    {
        if (_view == null) return;
        _view.PropIcon = CbProp.SelectedIndex switch
        {
            0 => "box",
            1 => "door",
            2 => "boat",
            3 => "fire",
            4 => "statue",
            5 => "tree",
            6 => "bed",
            7 => "coffin",
            8 => "mark-excl",
            9 => "mark-quest",
            _ => "box",
        };
    }

    private void OnLayerToggled(object? sender, RoutedEventArgs e)
    {
        if (_syncing) return;
        _doc.ShowWalls = CbLayerWalls.IsChecked == true;
        _doc.ShowProps = CbLayerProps.IsChecked == true;
        _doc.ShowTemplates = CbLayerTemplates.IsChecked == true;
        _doc.ShowTokens = CbLayerTokens.IsChecked == true;
        SaveAll();
        _view?.InvalidateVisual();
    }

    private void OnVisionModeChanged(object? sender, RoutedEventArgs e)
    {
        if (_syncing) return;
        _doc.VisionMode = CbVisionMode.IsChecked == true;
        SaveAll();
        _view?.InvalidateVisual();
    }

    private void OnTool(object? sender, RoutedEventArgs e)
    {
        if (sender is not Button b || b.Tag is not string tool) return;
        _view.Tool = tool;
        ToolSelect.Classes.Set("on", tool == "select");
        ToolWall.Classes.Set("on", tool == "wall");
        ToolFog.Classes.Set("on", tool == "fog");
        ToolTemplate.Classes.Set("on", tool == "template");
        ToolProp.Classes.Set("on", tool == "prop");
        ToolRuler.Classes.Set("on", tool == "ruler");
    }

    private void OnAddToken(object? sender, RoutedEventArgs e)
    {
        var t = new Token
        {
            Name = "Новый",
            X = 5 + _doc.Tokens.Count % 10,
            Y = 5 + _doc.Tokens.Count / 10,
            Color = "#70a3a2",
        };
        if (string.IsNullOrEmpty(t.Ref))
        {
            var pm = PersonalBestiary.Register(t.Name, "", "", t.Hp, t.Ac, t.Init, t.Notes);
            t.Ref = pm.Id;
        }
        _doc.Tokens.Add(t);
        SaveAll();
        _view.SetSelected(t);
        Sync();
        _view.InvalidateVisual();
    }

    private async void OnTokenImage(object? sender, RoutedEventArgs e)
    {
        if (_view?.Selected == null) return;
        var owner = TopLevel.GetTopLevel(this) as Window;
        var path = await FilePickerDialog.Pick(owner, "Картинка токена", "*.png;*.jpg;*.jpeg;*.bmp;*.webp");
        if (string.IsNullOrEmpty(path)) return;
        _view.Selected.ImagePath = path;
        SaveAll();
        _view.InvalidateVisual();
    }

    private void OnRotateToken(object? sender, RoutedEventArgs e)
    {
        if (_view?.Selected == null) return;
        _view.Selected.Rotation = (_view.Selected.Rotation + 90) % 360;
        SaveAll();
        _view.InvalidateVisual();
    }

    private void OnFlipTokenX(object? sender, RoutedEventArgs e)
    {
        if (_view?.Selected == null) return;
        _view.Selected.FlipX = !_view.Selected.FlipX;
        SaveAll();
        _view.InvalidateVisual();
    }

    private void OnFlipTokenY(object? sender, RoutedEventArgs e)
    {
        if (_view?.Selected == null) return;
        _view.Selected.FlipY = !_view.Selected.FlipY;
        SaveAll();
        _view.InvalidateVisual();
    }

    private void OnDeleteToken(object? sender, RoutedEventArgs e)
    {
        if (_view.Selected == null) return;
        _doc.Tokens.Remove(_view.Selected);
        _view.SetSelected(null);
        SaveAll();
        Sync();
        _view.InvalidateVisual();
    }

    private void OnTokenSelect(object? sender, SelectionChangedEventArgs e)
    {
        if (_syncing) return;
        if (TokenList.SelectedItem is Token t)
        {
            _view.SetSelected(t);
            _view.InvalidateVisual();
            Sync();
        }
    }

    private void RefreshList() => TokenList.ItemsSource = _doc.Tokens.ToList();

    private void OnFogBrushChanged(object? sender, NumericUpDownValueChangedEventArgs e)
    {
        _view.FogBrush = Math.Clamp((int)(EdFogBrush.Value ?? 1), 1, 6);
    }

    private void OnGridOffX(object? sender, NumericUpDownValueChangedEventArgs e)
    {
        if (_syncing) return;
        _doc.GridOffX = (double)(EdGridOffX.Value ?? 0);
        SaveAll();
        _view.InvalidateVisual();
    }

    private void OnGridOffY(object? sender, NumericUpDownValueChangedEventArgs e)
    {
        if (_syncing) return;
        _doc.GridOffY = (double)(EdGridOffY.Value ?? 0);
        SaveAll();
        _view.InvalidateVisual();
    }

    private void OnUndoWall(object? sender, RoutedEventArgs e)
    {
        if (_doc.Walls.Count == 0) return;
        _doc.Walls.RemoveAt(_doc.Walls.Count - 1);
        SaveAll();
        _view.InvalidateVisual();
    }

    private void OnClearWalls(object? sender, RoutedEventArgs e)
    {
        _doc.Walls.Clear();
        SaveAll();
        _view.InvalidateVisual();
    }

    private void OnClearTemplates(object? sender, RoutedEventArgs e)
    {
        _doc.Templates.Clear();
        SaveAll();
        _view.InvalidateVisual();
    }

    private void OnZoomIn(object? sender, RoutedEventArgs e) => _view.ZoomBy(1.15, new Point(_view.Bounds.Width / 2, _view.Bounds.Height / 2));
    private void OnZoomOut(object? sender, RoutedEventArgs e) => _view.ZoomBy(1 / 1.15, new Point(_view.Bounds.Width / 2, _view.Bounds.Height / 2));

    private void OnFit(object? sender, RoutedEventArgs e)
    {
        if (_view.Bounds.Width > 1 && _view.Bounds.Height > 1)
            _view.ResetView(_view.Bounds.Width, _view.Bounds.Height);
    }

    /* ---------------- открытие листов ---------------- */

    private void OnOpenSheet(object? sender, RoutedEventArgs e) => OpenCurrent();

    /// <summary>Быстрый лист поверх карты (двойной клик по токену).</summary>
    private void OpenQuickForSelected()
    {
        var t = _view?.Selected;
        if (t == null) return;

        if (t.Type == "mob")
        {
            OpenCurrent();
            return;
        }

        Hero? hero = null;
        try
        {
            var heroes = HeroStore.Load();
            hero = heroes.FirstOrDefault(h => h.Id == t.Ref)
                   ?? heroes.FirstOrDefault(h => string.Equals(h.Name, t.Name, StringComparison.CurrentCultureIgnoreCase));
        }
        catch { }

        var win = new QuickTokenSheet(t, hero, () =>
        {
            SaveAll();
            Live.RaiseMapChanged();
            _view.InvalidateVisual();
            Sync();
        });
        var owner = TopLevel.GetTopLevel(this) as Window;
        if (owner != null) win.ShowDialog(owner); else win.Show();
    }

    private void OpenCurrent()
    {
        var t = _view.Selected;
        if (t == null) return;
        if (t.Type == "mob")
        {
            var sheet = new MobSheet(t, () =>
            {
                SaveAll();
                _view.InvalidateVisual();
                Sync();
            });
            var owner = TopLevel.GetTopLevel(this) as Window;
            if (owner != null) sheet.ShowDialog(owner); else sheet.Show();
            return;
        }
        OpenSheet?.Invoke(t.Type, t.Ref.Length > 0 ? t.Ref : t.Name);
    }

    public void SelectToken(string name)
    {
        var t = _doc.Tokens.FirstOrDefault(x => string.Equals(x.Name, name, StringComparison.OrdinalIgnoreCase));
        if (t == null) return;
        _view.SetSelected(t);
        Sync();
        _view.InvalidateVisual();
    }

    public void AddHero(Hero h)
    {
        var existing = _doc.Tokens.FirstOrDefault(t =>
            t.Type == "player" && (t.Ref == h.Id || string.Equals(t.Name, h.Name, StringComparison.OrdinalIgnoreCase)));
        if (existing != null)
        {
            _view.SetSelected(existing);
            Sync();
            _view.InvalidateVisual();
            return;
        }

        var token = new Token
        {
            Name = h.Name,
            Type = "player",
            Ref = h.Id,
            Color = "#d99b4a",
            X = 5 + _doc.Tokens.Count % 10,
            Y = 5 + _doc.Tokens.Count / 10,
            Hp = h.Hp,
            MaxHp = h.MaxHp,
            Ac = h.Ac,
            Init = h.Init,
            VisionFt = h.Darkvision,
            Notes = string.Join(" · ", new[] { h.Class, h.Race }.Where(x => !string.IsNullOrWhiteSpace(x))),
        };
        _doc.Tokens.Add(token);
        SaveAll();
        _view.SetSelected(token);
        Sync();
        _view.InvalidateVisual();
    }

    public void AddNpc(Npc n)
    {
        var existing = _doc.Tokens.FirstOrDefault(t =>
            t.Type != "player" && (t.Ref == n.Id || string.Equals(t.Name, n.Name, StringComparison.CurrentCultureIgnoreCase)));
        if (existing != null)
        {
            _view.SetSelected(existing);
            Sync();
            _view.InvalidateVisual();
            return;
        }

        var token = new Token
        {
            Name = n.Name,
            Type = "mob",
            Ref = n.Id,
            Color = "#70a3a2",
            X = 5 + _doc.Tokens.Count % 10,
            Y = 5 + _doc.Tokens.Count / 10,
            Hp = n.Hp,
            MaxHp = n.Hp,
            Ac = n.Ac,
            Notes = string.Join(" · ", new[] { n.Race, n.Class, n.Faction, n.City }
                .Where(x => !string.IsNullOrWhiteSpace(x))),
        };
        _doc.Tokens.Add(token);
        SaveAll();
        _view.SetSelected(token);
        Sync();
        _view.InvalidateVisual();
    }

    /// <summary>Хиты/КД/инициатива монстра из статьи бестиария.</summary>
    private static (int Hp, int Ac, int Init, string Extra) BestiaryStats(string name, string cr, string mtype, string? edition = null)
    {
        int hp = 0, ac = 0, init = 0;
        string extra = "";
        try
        {
            var editions = edition == "2014" ? new[] { "2014", "2024" } : new[] { "2024", "2014" };
            foreach (var ed in editions)
            {
                var entry = DataStore.Load(ed, "bestiary")
                    .FirstOrDefault(x => string.Equals(x.N, name, StringComparison.OrdinalIgnoreCase))
                    ?? DataStore.Load(ed, "bestiary")
                       .FirstOrDefault(x => x.N.StartsWith(name, StringComparison.OrdinalIgnoreCase));
                if (entry == null) continue;
                var h = (entry.H ?? "") + "\n" + string.Join("\n", entry.P ?? new System.Collections.Generic.List<string>());
                var mAc = System.Text.RegularExpressions.Regex.Match(h, @"Класс (?:Защиты|Доспеха)\s*:?\s*(\d+)", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
                var mHp = System.Text.RegularExpressions.Regex.Match(h, @"Хиты\s*:?\s*(\d+)\s*\(([^)]*)\)", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
                if (!mHp.Success)
                    mHp = System.Text.RegularExpressions.Regex.Match(h, @"Хиты\s*:?\s*(\d+)", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
                var mInit = System.Text.RegularExpressions.Regex.Match(h, @"Инициатива\s*([+\-\u2212]?\d+)", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
                if (mAc.Success && int.TryParse(mAc.Groups[1].Value, out var a)) ac = a;
                if (mHp.Success && int.TryParse(mHp.Groups[1].Value, out var hpv)) hp = hpv;
                if (mInit.Success)
                {
                    var iv = mInit.Groups[1].Value.Replace('\u2212', '-');
                    if (int.TryParse(iv, out var ivv)) init = ivv;
                }
                else
                {
                    // 2014: инициативы нет, берём модификатор Ловкости
                    var mAgi = System.Text.RegularExpressions.Regex.Match(h,
                        @"Лов\s*\d+\s*\(\s*([+\-\u2212]?\d*)\s*\)",
                        System.Text.RegularExpressions.RegexOptions.IgnoreCase);
                    if (mAgi.Success)
                    {
                        var av = mAgi.Groups[1].Value.Replace('\u2212', '-').Trim();
                        if (int.TryParse(av, out var avv)) init = avv;
                    }
                }
                if (mHp.Success && mHp.Groups.Count > 2 && mHp.Groups[2].Success)
                    extra = "Хиты: " + mHp.Groups[1].Value + " (" + mHp.Groups[2].Value + ")";
                break;
            }
        }
        catch { }
        return (hp, ac, init, extra);
    }


    /// <summary>Загрузить свою картинку карты как новую локацию.</summary>
    private async void OnLoadCustomMap(object? sender, RoutedEventArgs e)
    {
        var owner = TopLevel.GetTopLevel(this) as Window;
        var path = await FilePickerDialog.Pick(owner, "Выбрать картинку карты",
            "*.png;*.jpg;*.jpeg;*.webp;*.bmp;*.gif");
        if (string.IsNullOrEmpty(path)) return;
        LoadCustomMap(path);
    }

    private void LoadCustomMap(string path)
    {
        try
        {
            SaveAll();
            var name = System.IO.Path.GetFileNameWithoutExtension(path);
            if (string.IsNullOrWhiteSpace(name)) name = "Своя карта";
            var doc = MapStore.NewMap(name);
            var dest = CopyExternalBackground(path);
            if (!string.IsNullOrEmpty(dest)) doc.Background = dest;

            _book.Maps.Add(doc);
            _book.Active = _book.Maps.Count - 1;
            RefreshLocations();
            BindMap(doc);

            if (!string.IsNullOrEmpty(dest))
            {
                var sz = ImageSize(dest);
                if (sz.Width > 0 && sz.Height > 0) FitMapToImage(sz);
                _view.SetBackground(dest);
                _doc.EnsureVision();
            }
            SaveAll();
            Sync();
            _view.InvalidateVisual();
        }
        catch { }
    }

    /// <summary>Скопировать внешнюю картинку в папку кампании.</summary>
    private static string? CopyExternalBackground(string path)
    {
        try
        {
            if (!System.IO.File.Exists(path)) return null;
            var destDir = System.IO.Path.Combine(AppPaths.Dir, "backgrounds");
            System.IO.Directory.CreateDirectory(destDir);
            var baseName = System.IO.Path.GetFileNameWithoutExtension(path);
            var ext = System.IO.Path.GetExtension(path);
            if (string.IsNullOrEmpty(ext)) ext = ".png";
            var safe = new string(baseName.Where(c => !System.IO.Path.GetInvalidFileNameChars().Contains(c)).ToArray());
            if (string.IsNullOrWhiteSpace(safe)) safe = "map";
            var dest = System.IO.Path.Combine(destDir, safe + ext);
            if (System.IO.File.Exists(dest)) dest = System.IO.Path.Combine(destDir, safe + "-" + DateTime.Now.ToString("HHmmss") + ext);
            System.IO.File.Copy(path, dest, true);
            return dest;
        }
        catch { return null; }
    }

    /// <summary>Поставить своего монстра из личного бестиария на карту.</summary>
    public void AddCustomMonster(HomebrewMonster m)
    {
        if (m == null) return;
        var notes = "Свой монстр";
        if (!string.IsNullOrWhiteSpace(m.Cr)) notes += " · ОП " + m.Cr;
        if (!string.IsNullOrWhiteSpace(m.Type)) notes += " · " + m.Type;
        if (!string.IsNullOrWhiteSpace(m.Attacks)) notes += "\n" + m.Attacks.Trim();
        if (!string.IsNullOrWhiteSpace(m.Features)) notes += "\n" + m.Features.Trim();
        if (!string.IsNullOrWhiteSpace(m.Notes)) notes += "\n" + m.Notes.Trim();

        var t = new Token
        {
            Name = string.IsNullOrWhiteSpace(m.Name) ? "Монстр" : m.Name,
            Type = "mob",
            Ref = m.Name,
            Color = "#7c2a2c",
            X = 5 + _doc.Tokens.Count % 10,
            Y = 5 + _doc.Tokens.Count / 10,
            Hp = Math.Max(1, m.Hp),
            MaxHp = Math.Max(1, m.Hp),
            Ac = m.Ac,
            Notes = notes,
        };
        _doc.Tokens.Add(t);
        SaveAll();
        _view.SetSelected(t);
        Sync();
        _view.InvalidateVisual();
    }

    public void AddFromBestiary(string name, string cr, string mtype, string? edition = null)
    {
        var stats = BestiaryStats(name, cr, mtype, edition);
        var t = new Token
        {
            Name = name,
            Type = "mob",
            Ref = name,
            Color = "#7c2a2c",
            X = 5 + _doc.Tokens.Count % 10,
            Y = 5 + _doc.Tokens.Count / 10,
            Hp = stats.Hp > 0 ? stats.Hp : 10,
            MaxHp = stats.Hp > 0 ? stats.Hp : 10,
            Ac = stats.Ac > 0 ? stats.Ac : 10,
            Init = stats.Init,
            Notes = (string.IsNullOrEmpty(cr) ? "" : "Опасность: " + cr + "\n")
                    + (string.IsNullOrEmpty(mtype) ? "" : "Тип: " + mtype)
                    + (stats.Extra.Length > 0 ? "\n" + stats.Extra : ""),
        };
        _doc.Tokens.Add(t);
        SaveAll();
        _view.SetSelected(t);
        Sync();
        _view.InvalidateVisual();
    }

    /// <summary>Ставит на текущую карту всех противников из генератора стычек.</summary>
    public void PlaceEncounter(EncounterSpec enc)
    {
        int total = 0;
        foreach (var g in enc.Groups) total += g.Count;
        if (total == 0) return;

        if (enc.CreateMap) CreateEncounterMap(enc);

        var positions = PatternPositions(enc.Placement, total, _doc.Cols, _doc.Rows);
        var notes = "Стычка" + (string.IsNullOrWhiteSpace(enc.Difficulty) ? "" : " · " + enc.Difficulty)
                    + (string.IsNullOrWhiteSpace(enc.Composition) ? "" : " · " + enc.Composition)
                    + (string.IsNullOrWhiteSpace(enc.Terrain) ? "" : "\nМестность: " + enc.Terrain)
                    + (string.IsNullOrWhiteSpace(enc.Placement) ? "" : "\nРасположение: " + enc.Placement)
                    + (string.IsNullOrWhiteSpace(enc.Activity) ? "" : "\n" + enc.Activity)
                    + (string.IsNullOrWhiteSpace(enc.Twist) ? "" : "\n" + enc.Twist);

        int idx = 0;
        foreach (var g in enc.Groups)
        {
            for (int i = 0; i < g.Count; i++)
            {
                var stats = BestiaryStats(g.Name, g.Cr, g.MType, g.Edition);
                var pos = positions[Math.Min(idx, positions.Count - 1)];
                _doc.Tokens.Add(new Token
                {
                    Name = g.Count > 1 ? $"{g.Name} {i + 1}" : g.Name,
                    Type = "mob",
                    Ref = g.Name,
                    Hp = g.Hp > 0 ? g.Hp : (stats.Hp > 0 ? stats.Hp : 10),
                    MaxHp = g.Hp > 0 ? g.Hp : (stats.Hp > 0 ? stats.Hp : 10),
                    Ac = g.Ac > 0 ? g.Ac : (stats.Ac > 0 ? stats.Ac : 10),
                    Init = stats.Init,
                    Color = string.IsNullOrWhiteSpace(g.Color) ? "#7c2a2c" : g.Color,
                    X = pos.X,
                    Y = pos.Y,
                    Notes = notes,
                });
                idx++;
            }
        }

        SaveAll();
        Sync();
        _view.InvalidateVisual();
    }

    /// <summary>Новая локация с фоновым изображением под ландшафт.</summary>
    private void CreateEncounterMap(EncounterSpec enc)
    {
        try
        {
            SaveAll();
            string landscape = string.IsNullOrWhiteSpace(enc.Landscape) ? "Лес" : enc.Landscape;
            var doc = MapStore.NewMap(landscape + " · стычка");
            string? bg = CopyLandscapeBackground(landscape);
            if (!string.IsNullOrEmpty(bg)) doc.Background = bg;

            _book.Maps.Add(doc);
            _book.Active = _book.Maps.Count - 1;
            RefreshLocations();
            BindMap(doc);

            if (!string.IsNullOrEmpty(bg))
            {
                var sz = ImageSize(bg);
                if (sz.Width > 0 && sz.Height > 0) FitMapToImage(sz);
                _view.SetBackground(bg);
                _doc.EnsureVision();
            }
        }
        catch { }
    }

    private static readonly Dictionary<string, string> LandscapeKeys = new()
    {
        ["Лес"] = "forest", ["Поле"] = "field", ["Подземелье"] = "dungeon",
        ["Дом"] = "house", ["Подвал"] = "basement", ["Пещера"] = "cave",
    };

    /// <summary>Скопировать фоновый рисунок из ресурсов программы в папку кампании.</summary>
    private static string? CopyLandscapeBackground(string landscape)
    {
        try
        {
            if (!LandscapeKeys.TryGetValue(landscape, out var key)) key = "forest";
            var srcDir = System.IO.Path.Combine(AppContext.BaseDirectory, "Assets", "Backgrounds");
            var variants = new List<string>();
            for (int v = 1; v <= 2; v++)
            {
                var f = System.IO.Path.Combine(srcDir, key + "-" + v + ".jpg");
                if (System.IO.File.Exists(f)) variants.Add(f);
            }
            if (variants.Count == 0) return null;

            var src = variants[Random.Shared.Next(variants.Count)];
            var destDir = System.IO.Path.Combine(AppPaths.Dir, "backgrounds");
            System.IO.Directory.CreateDirectory(destDir);
            var dest = System.IO.Path.Combine(destDir, System.IO.Path.GetFileName(src));
            System.IO.File.Copy(src, dest, true);
            return dest;
        }
        catch { return null; }
    }

    /// <summary>Позиции врагов: окружают, преследуют, встали на пути или засада.</summary>
    private static List<(int X, int Y)> PatternPositions(string placement, int count, int cols, int rows)
    {
        var list = new List<(int X, int Y)>();
        int cx = Math.Max(1, cols / 2), cy = Math.Max(1, rows / 2);
        var rnd = Random.Shared;

        int ClampX(int x) => Math.Clamp(x, 0, Math.Max(0, cols - 1));
        int ClampY(int y) => Math.Clamp(y, 0, Math.Max(0, rows - 1));

        switch (placement)
        {
            case "Окружают":
            {
                double rx = Math.Max(2.0, cols * 0.34), ry = Math.Max(2.0, rows * 0.34);
                for (int i = 0; i < count; i++)
                {
                    double a = 2 * Math.PI * i / Math.Max(1, count) + (rnd.NextDouble() - 0.5) * 0.25;
                    list.Add((ClampX((int)Math.Round(cx + Math.Cos(a) * rx)),
                              ClampY((int)Math.Round(cy + Math.Sin(a) * ry))));
                }
                break;
            }
            case "Преследуют":
            {
                int perRow = Math.Max(1, Math.Min(count, 4));
                int startY = Math.Max(1, rows - 2);
                for (int i = 0; i < count; i++)
                {
                    int row = i / perRow;
                    int col = i % perRow;
                    int x = cx - (perRow - 1) + col * 2 + rnd.Next(-1, 2);
                    int y = startY - row * 2 - rnd.Next(0, 2);
                    list.Add((ClampX(x), ClampY(y)));
                }
                break;
            }
            case "Встали на пути":
            {
                for (int i = 0; i < count; i++)
                {
                    int x = 2 + (int)Math.Round((cols - 4.0) * (i + 0.5) / Math.Max(1, count));
                    int y = cy + rnd.Next(-1, 2);
                    list.Add((ClampX(x), ClampY(y)));
                }
                break;
            }
            case "Засада":
            {
                for (int i = 0; i < count; i++)
                {
                    int side = i % 4;
                    int x, y;
                    if (side == 0) { x = rnd.Next(0, Math.Max(1, cols)); y = rnd.Next(0, Math.Max(1, rows / 3)); }
                    else if (side == 1) { x = rnd.Next(0, Math.Max(1, cols)); y = rnd.Next(Math.Max(1, rows * 2 / 3), Math.Max(1, rows)); }
                    else if (side == 2) { x = rnd.Next(0, Math.Max(1, cols / 3)); y = rnd.Next(0, Math.Max(1, rows)); }
                    else { x = rnd.Next(Math.Max(1, cols * 2 / 3), Math.Max(1, cols)); y = rnd.Next(0, Math.Max(1, rows)); }
                    list.Add((ClampX(x), ClampY(y)));
                }
                break;
            }
            default:
            {
                var used = new HashSet<(int, int)>();
                int guard = 0;
                while (list.Count < count && guard++ < count * 40)
                {
                    var p = (rnd.Next(1, Math.Max(2, cols - 1)), rnd.Next(1, Math.Max(2, rows - 1)));
                    if (used.Add(p)) list.Add(p);
                }
                while (list.Count < count) list.Add((ClampX(cx), ClampY(cy)));
                break;
            }
        }
        while (list.Count < count) list.Add((ClampX(cx), ClampY(cy)));
        return list;
    }

/* ---------------- фон / экран игроков ---------------- */

    private async void OnBackground(object? sender, RoutedEventArgs e)
    {
        var owner = TopLevel.GetTopLevel(this) as Window;
        var path = await FilePickerDialog.Pick(owner, "Выбрать фон карты", "*.png;*.jpg;*.jpeg;*.bmp;*.webp;*.gif");
        if (string.IsNullOrEmpty(path)) return;

        PixelSize orig = ImageSize(path);
        if (ImageCache.Get(path, 4000) != null)
        {
            var dlg = new BackgroundPreviewDialog(path, orig, _doc);
            bool ok = owner != null ? await dlg.ShowDialog<bool>(owner) : false;
            if (!ok) return;
            if (dlg.FitMap) FitMapToImage(orig);
        }

        _view.SetBackground(path);
        SaveAll();
        Sync();
        _view.InvalidateVisual();
    }

    /// <summary>Пересчитать число клеток так, чтобы 1 клетка = N px картинки (без растяжения).</summary>
    private void FitCellsToBackground()
    {
        try
        {
            if (string.IsNullOrEmpty(_doc.Background) || !System.IO.File.Exists(_doc.Background)) return;
            var sz = ImageSize(_doc.Background);
            int cell = Math.Max(16, _doc.GridSize);
            int cols = Math.Clamp((int)Math.Ceiling(sz.Width / (double)cell), 5, 200);
            int rows = Math.Clamp((int)Math.Ceiling(sz.Height / (double)cell), 5, 200);
            if (cols * rows > 40000) rows = Math.Max(5, 40000 / cols);
            _doc.Cols = cols;
            _doc.Rows = rows;
            _doc.EnsureVision();
            _view?.ResetVisionCache();
        }
        catch { }
    }

    private void OnCalibrate(object? sender, RoutedEventArgs e)
    {
        if (BtnCalib == null) return;
        BtnCalib.Content = "Кликните два угла клетки";
        if (CalibHint != null) CalibHint.IsVisible = true;
        _view.StartCalibration();
    }

    /// <summary>Применить калибровку по двум кликам: размер клетки и сдвиг сетки.</summary>
    private void ApplyCalibration(Avalonia.Point a, Avalonia.Point b)
    {
        if (BtnCalib != null) BtnCalib.Content = "Калибровать сетку (2 клика)";
        if (CalibHint != null) CalibHint.IsVisible = false;

        double dx = b.X - a.X, dy = b.Y - a.Y;
        double distPx = Math.Sqrt(dx * dx + dy * dy) / Math.Max(0.05, _view.Zoom);
        int cell = Math.Clamp((int)Math.Round(distPx), 16, 400);

        _doc.GridSize = cell;
        FitCellsToBackground();

        // сдвиг: первая точка должна стать углом клетки
        double g = cell * _view.Zoom;
        var off = _view.Offset;
        double gx = (a.X - off.X) / g;
        double gy = (a.Y - off.Y) / g;
        _doc.GridOffX = Math.Clamp(Math.Round(gx) - gx, -1, 1);
        _doc.GridOffY = Math.Clamp(Math.Round(gy) - gy, -1, 1);

        SaveAll();
        Sync();
        _view.InvalidateVisual();
    }

    /// <summary>Настоящий размер картинки в пикселях (не масштабированный).</summary>
    private static PixelSize ImageSize(string path)
    {
        try
        {
            using var probe = new Avalonia.Media.Imaging.Bitmap(path);
            return probe.PixelSize;
        }
        catch { return new PixelSize(1280, 720); }
    }

    /// <summary>Размер карты под картинку: клетки считаются от её пикселей.</summary>
    private void FitMapToImage(PixelSize size)
    {
        int cell = Math.Max(32, _doc.GridSize);
        int cols = Math.Clamp((int)Math.Round(size.Width / (double)cell), 5, 300);
        int rows = Math.Clamp((int)Math.Round(size.Height / (double)cell), 5, 300);
        _doc.Cols = cols;
        _doc.Rows = rows;
        _doc.EnsureVision();

        double w = _view.Bounds.Width > 10 ? _view.Bounds.Width : 900;
        double h = _view.Bounds.Height > 10 ? _view.Bounds.Height : 600;
        _view.ResetView(w, h);
    }

    private void OnClearBackground(object? sender, RoutedEventArgs e)
    {
        _doc.BgScale = 0;
        _view.SetBackground("");
        SaveAll();
    }

    public void ShowPlayerView() => OpenPlayerWindow();

    private void OnPlayerView(object? sender, RoutedEventArgs e) => OpenPlayerWindow();

    private void OpenPlayerWindow()
    {
        Live.AttachDoc(_doc);
        if (Live.EnsureWindow()) Live.ShowMap();
    }

    /* ---------------- диалоги ---------------- */

    private void Notify(string text)
    {
        var owner = TopLevel.GetTopLevel(this) as Window;
        var win = DialogBase("Сообщение", 380, 170);
        var tb = new TextBlock { Text = text, TextWrapping = TextWrapping.Wrap, Margin = new Thickness(16, 16, 16, 8), Foreground = Pal.B("#efe3d2") };
        var ok = new Button { Content = "ОК", HorizontalAlignment = HorizontalAlignment.Right, Margin = new Thickness(0, 0, 16, 12), Classes = { "goldbtn" } };
        ok.Click += (_, _) => win.Close();
        var sp = new StackPanel();
        sp.Children.Add(tb);
        sp.Children.Add(ok);
        win.Content = sp;
        if (owner != null) win.ShowDialog(owner); else win.Show();
    }

    private async System.Threading.Tasks.Task<bool> Confirm(string text)
    {
        var owner = TopLevel.GetTopLevel(this) as Window;
        bool result = false;
        var win = DialogBase("Подтверждение", 380, 170);
        var tb = new TextBlock { Text = text, TextWrapping = TextWrapping.Wrap, Margin = new Thickness(16, 16, 16, 8), Foreground = Pal.B("#efe3d2") };
        var row = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Right, Margin = new Thickness(0, 0, 16, 12), Spacing = 8 };
        var yes = new Button { Content = "Удалить", Classes = { "goldbtn" } };
        var no = new Button { Content = "Отмена" };
        yes.Click += (_, _) => { result = true; win.Close(); };
        no.Click += (_, _) => { result = false; win.Close(); };
        row.Children.Add(no);
        row.Children.Add(yes);
        var sp = new StackPanel();
        sp.Children.Add(tb);
        sp.Children.Add(row);
        win.Content = sp;
        if (owner != null) await win.ShowDialog(owner); else win.Show();
        return result;
    }

    private async System.Threading.Tasks.Task<string?> Prompt(string title, string initial, Window? owner)
    {
        var win = DialogBase(title, 400, 180);
        var box = new TextBox
        {
            Text = initial, Margin = new Thickness(16, 16, 16, 8),
            Background = Pal.B("#1c1714"), Foreground = Pal.B("#efe3d2"),
            BorderBrush = Pal.B("#352a21"), CornerRadius = new CornerRadius(8), Padding = new Thickness(10, 7),
        };
        var ok = new Button { Content = "ОК", HorizontalAlignment = HorizontalAlignment.Right, Margin = new Thickness(0, 0, 16, 14), Classes = { "goldbtn" } };
        string? result = null;
        ok.Click += (_, _) => { result = box.Text; win.Close(); };
        var sp = new StackPanel();
        sp.Children.Add(box);
        sp.Children.Add(ok);
        win.Content = sp;
        if (owner != null) await win.ShowDialog(owner); else win.Show();
        return result;
    }

    private static Window DialogBase(string title, double w, double h) => new()
    {
        Title = title,
        Width = w,
        Height = h,
        Background = Pal.B("#100d0b"),
        WindowStartupLocation = WindowStartupLocation.CenterOwner,
    };
}
