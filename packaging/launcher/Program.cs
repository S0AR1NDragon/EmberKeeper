// ============================================================
// EmberKeeper · настольное приложение для Windows
//
// Запускает локальный LAN-сервер (node server.mjs) и открывает
// приложение в окне WebView2. Если WebView2 недоступен — открывает
// приложение в системном браузере.
//
// Важно про запуск:
//  · готовность сервера определяем по его собственной строке
//    {"ready":true,…}, а не только по HTTP-опросу;
//  · HTTP-проверки идут на 127.0.0.1 и мимо системного прокси:
//    иначе «localhost» уходит в прокси/VPN и висит до таймаута;
//  · второй экземпляр не поднимает второй сервер, а открывает окно
//    к уже работающему.
// ============================================================

using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace EmberKeeper;

internal static class Program
{
    private static Process? _server;
    private static int _port = 8080;
    private static string? PlayersUrl;
    private static StreamWriter? _logWriter;
    private static string _serverError = "";
    private static readonly List<string> ServerOutput = new();
    private static bool _consoleMode;
    private static volatile bool _serverReady;
    private static string _hostTokenFile = "";           // сюда сервер запишет «я закрываюсь по просьбе»
    private static string _nodeProblem = "";
    private static Mutex? _single;
    // метка «идёт обновление» в %TEMP%: уникальный суффикс, чтобы не пересечься с другим запуском
    private static readonly string RunTag = Guid.NewGuid().ToString("N");

    private static string BaseUrl(int port) => $"http://127.0.0.1:{port}/";

    /* ---------------- точка входа ---------------- */

    [STAThread]
    private static void Main(string[] args)
    {
        ApplicationConfiguration.Initialize();
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
        Application.ThreadException += (_, e) => Unhandled("интерфейс", e.Exception);
        AppDomain.CurrentDomain.UnhandledException += (_, e) => Unhandled("фон", e.ExceptionObject as Exception);

        _consoleMode = args.Any(a => string.Equals(a, "--console", StringComparison.OrdinalIgnoreCase));

        // аварийный запуск «как в первый раз»: стираем кэш движка окна.
        // Нужен, если после обновления остался старый CSS (тёмный экран).
        if (args.Any(a => string.Equals(a, "--reset-cache", StringComparison.OrdinalIgnoreCase)))
        {
            ResetWebCache();
            Info("кэш окна стёрт по ключу --reset-cache");
        }

        // режим обновления: приложение уже закрыто (или закрывается) — ставим новую версию
        if (args.Any(a => string.Equals(a, "--apply-update", StringComparison.OrdinalIgnoreCase)))
        {
            ApplyUpdate(args);
            return;
        }

        var baseDir = AppContext.BaseDirectory;
        Info($"запуск {Version()} · папка: {baseDir}");
        Info($"node: {NodeExe()}");

        if (!HasNode())
        {
            ShowFatal(
                "Не найден Node.js — ни рядом с приложением, ни в системе.\n\n" +
                "Установщик EmberKeeper кладёт node.exe рядом с EmberKeeper.exe. " +
                "Если файл пропал (например, удалён антивирусом), переустановите приложение " +
                "или скачайте Node.js LTS с https://nodejs.org.\n\n" +
                "Можно и без установки: открыть index.html в Chrome или Edge — " +
                "почти всё работает и так, кроме LAN-стола." +
                (string.IsNullOrWhiteSpace(_nodeProblem) ? "" : "\n\nПричина: " + _nodeProblem));
            return;
        }

        // метку «идёт обновление» от прошлого запуска больше не читаем
        try
        {
            var stale = Path.Combine(Path.GetTempPath(), "emberkeeper-update-" + RunTag + ".flag");
            if (File.Exists(stale)) File.Delete(stale);
        }
        catch (Exception ex) { Info("метка обновления не удалилась: " + ex.Message); }

        // уже запущенный экземпляр не должен плодить серверы
        _single = new Mutex(true, @"Local\EmberKeeperLauncher", out var isNew);
        if (!isNew)
        {
            Info("второй экземпляр: ищу работающий сервер");
            if (FindRunning(out var liveUrl2, out var livePlayers2, out _))
            {
                OpenUi(liveUrl2, livePlayers2);
                return;
            }
            if (!_consoleMode)
            {
                MessageBox.Show(
                    "EmberKeeper уже запущен.\n\nЕсли окно не видно — щёлкните значок EmberKeeper на панели задач.",
                    "EmberKeeper", MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
            return;
        }

        // 1) сервер этой же версии уже работает (например, окно закрыли, а процесс остался)
        if (FindRunning(out var liveUrl, out var livePlayers, out var livePort))
        {
            Info($"подключаюсь к работающему серверу на порту {livePort}");
            OpenUi(liveUrl, livePlayers);
            return;
        }

        // 2) поднимаем свой
        var started = false;
        var url = BaseUrl(8080);
        for (var attempt = 0; attempt < 3 && !started; attempt++)
        {
            started = StartServer(baseDir, out var tryUrl);
            if (started) { url = tryUrl; break; }

            Info($"попытка {attempt + 1} не удалась: {_serverError}");
            try { if (_server is { HasExited: false }) _server.Kill(entireProcessTree: true); } catch { }
            if (_serverError.Contains("занят") || _serverError.Contains("port-busy")) Thread.Sleep(300);
        }
        if (!started)
        {
            try { if (_server is { HasExited: false }) _server.Kill(entireProcessTree: true); } catch { }
            ShowFatal(ServerFailureReport());
            return;
        }

        try
        {
            OpenUi(url, PlayersUrl);
        }
        finally
        {
            StopServer();
        }
    }

    /// <summary>Открывает окно приложения; если WebView2 не завёлся — системный браузер.</summary>
    private static void OpenUi(string url, string? playersUrl)
    {
        url += "?licenseDesktop=1"; // не переключать Windows на браузерный код при сбое API
        try
        {
            Info($"открываю окно: {url}");
            RunWindow(url, playersUrl);
            Info(UpdateInProgress() ? "окно закрыто: идёт обновление" : "окно закрыто пользователем");
        }
        catch (Exception ex)
        {
            Info("WebView2 недоступен: " + ex.Message);
            try
            {
                Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
                Info("открыл в браузере, жду закрытия");
                WaitForExit();
            }
            catch (Exception ex2)
            {
                ShowFatal("Не удалось открыть приложение: " + ex2.Message +
                          "\n\nОткройте вручную: " + url);
            }
        }
    }

    /// <summary>Удаляет кэш WebView2 этого приложения (не трогает пароли и куки профиля).</summary>
    private static void ResetWebCache()
    {
        // Папки кэша внутри профиля WebView2. Профиль (localStorage с кампаниями
        // и настройками) не трогаем — удаляются только кэши страниц.
        var roots = new[]
        {
            Path.Combine(AppContext.BaseDirectory, "EBWebView"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "EmberKeeper", "EBWebView"),
        };
        foreach (var root in roots)
        {
            if (!Directory.Exists(root)) continue;
            foreach (var child in new[] { "Default\\Cache", "Default\\Code Cache", "Default\\GPUCache", "Default\\Service Worker", "ShaderCache", "GrShaderCache" })
            {
                var path = Path.Combine(root, child);
                try { if (Directory.Exists(path)) Directory.Delete(path, recursive: true); }
                catch (Exception ex) { Info($"кэш {child} не стёрт: {ex.Message}"); }
            }
        }
    }

    /* ---------------- окно ---------------- */

    private static void RunWindow(string url, string? playersUrl)
    {
        var form = new Form
        {
            Text = "EmberKeeper — компаньон мастера D&D 5e" +
                   (playersUrl is null ? "" : "   ·   игроки: " + playersUrl),
            Width = 1440,
            Height = 900,
            MinimumSize = new Size(960, 600),
            StartPosition = FormStartPosition.CenterScreen,
            BackColor = Color.FromArgb(11, 8, 6),
            Icon = LoadIcon(),
        };

        var web = new WebView2 { Dock = DockStyle.Fill };
        form.Controls.Add(web);
        WatchServer(form);   // если сервер уйдёт на обновление — закроем это окно сами

        var ready = false;
        form.Shown += async (_, _) =>
        {
            try
            {
                Info("WebView2: создаю окружение");
                var env = await CoreWebView2Environment.CreateAsync();
                await web.EnsureCoreWebView2Async(env);
                web.CoreWebView2.Settings.AreDefaultContextMenusEnabled = true;
                web.CoreWebView2.Settings.IsStatusBarEnabled = false;
                web.CoreWebView2.Settings.AreDevToolsEnabled = Debugger.IsAttached;
                // разрешаем полноэкранный режим карты (F11)
                web.CoreWebView2.ContainsFullScreenElementChanged += (_, _) =>
                    form.FormBorderStyle = web.CoreWebView2.ContainsFullScreenElement
                        ? FormBorderStyle.None
                        : FormBorderStyle.Sizable;
                // Ссылка установки Ollama открывается в обычном браузере, а не в окне мастера.
                web.CoreWebView2.NewWindowRequested += (_, e) =>
                {
                    if (!string.Equals(e.Uri, "https://ollama.com/download", StringComparison.OrdinalIgnoreCase)) return;
                    e.Handled = true;
                    try { Process.Start(new ProcessStartInfo(e.Uri) { UseShellExecute = true }); } catch { }
                };
                Info($"WebView2: перехожу на {url}");
                web.CoreWebView2.Navigate(url);
                ready = true;
            }
            catch (Exception ex)
            {
                Info("WebView2: ошибка " + ex.Message);
                try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); }
                catch { }
                form.Close();
            }
        };

        // F11 — полный экран
        form.KeyPreview = true;
        form.KeyDown += (_, e) =>
        {
            if (e.KeyCode == Keys.F11)
            {
                form.FormBorderStyle = form.FormBorderStyle == FormBorderStyle.None
                    ? FormBorderStyle.Sizable
                    : FormBorderStyle.None;
                form.WindowState = form.FormBorderStyle == FormBorderStyle.None
                    ? FormWindowState.Maximized
                    : FormWindowState.Normal;
            }
        };

        Info("окно: показываю");
        Application.Run(form);
        // окно закрыли: гасим сервер; если это было обновление — установщик уже работает
        if (!UpdateInProgress()) StopServer();
        else Info("обновление: установщик работает, приложение перезапустится само");
        if (!ready) Info("окно закрылось до готовности WebView2");
    }

    /* ---------------- сервер ---------------- */

    private static bool StartServer(string baseDir, out string url)
    {
        _serverReady = false;
        ServerOutput.Clear();
        _serverError = "";
        url = BaseUrl(8080);

        var serverJs = Path.Combine(baseDir, "server.mjs");
        if (!File.Exists(serverJs))
        {
            _serverError = "В папке приложения нет server.mjs.";
            return false;
        }
        // сервер живёт в двух файлах: server.mjs + server-room.mjs
        if (!File.Exists(Path.Combine(baseDir, "server-room.mjs")))
        {
            _serverError = "В папке приложения нет server-room.mjs — установка неполная.";
            return false;
        }

        _port = FreePort(8080);
        url = BaseUrl(_port);
        PlayersUrl = null;

        var psi = new ProcessStartInfo(NodeExe())
        {
            WorkingDirectory = baseDir,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
        };
        psi.ArgumentList.Add(serverJs);
        psi.ArgumentList.Add("--port");
        psi.ArgumentList.Add(_port.ToString());
        psi.ArgumentList.Add("--quiet");
        psi.ArgumentList.Add("--host");   // команду обновления принимаем только в окне и только с этой машины
        // метка «остановка по просьбе»: сервер создаёт её перед выходом на обновление
        try
        {
            _hostTokenFile = Path.Combine(Path.GetTempPath(), "emberkeeper-update-" + RunTag + ".flag");
            try { File.Delete(_hostTokenFile); } catch { }
            psi.ArgumentList.Add("--stop-flag");
            psi.ArgumentList.Add(_hostTokenFile);
        }
        catch { _hostTokenFile = ""; }
        Info($"старт: {NodeExe()} {serverJs} --port {_port} (cwd={baseDir})");

        try { _server = Process.Start(psi); }
        catch (Exception ex)
        {
            _serverError = "node.exe не запускается: " + ex.Message;
            return false;
        }
        if (_server is null) { _serverError = "node.exe не запускается."; return false; }

        var logPath = Path.Combine(Path.GetTempPath(), "emberkeeper-server.log");
        StreamWriter? log = null;
        try
        {
            log = new StreamWriter(logPath, append: false) { AutoFlush = true };
            var writer = log;   // захватываем локально: обнуление _logWriter не сломает обработчик
            _server.OutputDataReceived += (_, e) =>
            {
                if (e.Data is null) return;
                try { writer.WriteLine(e.Data); } catch { }
                if (ServerOutput.Count < 60) ServerOutput.Add(e.Data);
                ParseReadyLine(e.Data);
            };
            _server.ErrorDataReceived += (_, e) =>
            {
                if (e.Data is null) return;
                try { writer.WriteLine("ERR " + e.Data); } catch { }
                if (ServerOutput.Count < 60) ServerOutput.Add("ERR " + e.Data);
                ParseReadyLine(e.Data);
            };
            _server.BeginOutputReadLine();
            _server.BeginErrorReadLine();
        }
        catch { }
        _logWriter = log;

        // Ждём готовности. Основной сигнал — собственная строка сервера
        // {"ready":true,…}: она приходит за доли секунды и не зависит от
        // прокси, VPN и IPv6. HTTP и TCP — лишь подстраховка.
        var deadline = DateTime.UtcNow.AddSeconds(30);
        while (DateTime.UtcNow < deadline)
        {
            if (_server.HasExited)
            {
                _serverError = $"Сервер завершился с кодом {_server.ExitCode}.";
                return false;
            }
            if (_serverReady) return true;
            if (TcpProbe(_port)) return true;
            if (ApiInfo(_port) is not null) return true;
            Thread.Sleep(120);
        }
        _serverError = "Сервер не ответил за 30 секунд.";
        return false;
    }

    /// <summary>
    /// Следит за завершением сервера. Если он ушёл на обновление, окно нужно
    /// закрыть: установщик перезапустит приложение, а не покажет «сервер упал».
    /// </summary>
    private static void WatchServer(Form? form)
    {
        var t = new Thread(() =>
        {
            try
            {
                if (_server is null) return;
                _server.WaitForExit();
            }
            catch { return; }
            var updating = UpdateInProgress();
            Info(updating ? "сервер остановлен для обновления" : "сервер завершился неожиданно");
            if (!updating) return;
            try
            {
                // окно могло остаться открытым, хотя сервер уже ушёл
                if (form is { IsDisposed: false }) form.BeginInvoke(new Action(() => form.Close()));
            }
            catch { }
        }) { IsBackground = true, Name = "emberkeeper-watch" };
        t.Start();
    }

    /// <summary>Разбирает служебную строку сервера: {"ready":true,players,version}.</summary>
    private static void ParseReadyLine(string line)
    {
        var trimmed = line.Trim();
        if (!trimmed.StartsWith('{') || !trimmed.Contains("\"ready\"")) return;
        try
        {
            using var doc = JsonDocument.Parse(trimmed);
            var root = doc.RootElement;
            var ready = root.TryGetProperty("ready", out var r) && r.ValueKind == JsonValueKind.True;
            if (!ready)
            {
                var code = root.TryGetProperty("error", out var e) ? e.GetString() : null;
                _serverError = code switch
                {
                    "port-busy" => "Порт занят другим процессом.",
                    "port-denied" => "Нет прав на выбранный порт.",
                    null => "Сервер сообщил об ошибке.",
                    _ => "Сервер сообщил об ошибке: " + code,
                };
                return;
            }
            _serverReady = true;
            if (PlayersUrl is null && root.TryGetProperty("players", out var arr)
                && arr.ValueKind == JsonValueKind.Array && arr.GetArrayLength() > 0)
            {
                PlayersUrl = arr[0].GetString();
            }
        }
        catch { /* не JSON — не наша строка */ }
    }

    /* ---------------- поиск уже работающего сервера ---------------- */

    /// <summary>Сервер оставил метку «останавливаюсь на обновление».</summary>
    private static bool UpdateInProgress()
        => !string.IsNullOrEmpty(_hostTokenFile) && File.Exists(_hostTokenFile);

    private static bool FindRunning(out string url, out string? playersUrl, out int port)
    {
        url = "";
        playersUrl = null;
        port = 0;
        for (var p = 8080; p <= 8092; p++)
        {
            if (!TcpProbe(p, 250)) continue;
            var info = ApiInfo(p);
            if (info is null) continue;
            try
            {
                var root = info.RootElement;
                if (!root.TryGetProperty("app", out var app) || app.GetString() != "emberkeeper") continue;
                // к чужой (старой) версии не подключаемся — иначе покажем устаревший интерфейс
                var serverVersion = root.TryGetProperty("version", out var v) ? v.GetString() : null;
                if (!string.IsNullOrEmpty(serverVersion) && serverVersion != Version())
                {
                    Info($"порт {p}: работает EmberKeeper {serverVersion}, у нас {Version()} — пропускаю");
                    continue;
                }
                if (root.TryGetProperty("players", out var arr) && arr.ValueKind == JsonValueKind.Array
                    && arr.GetArrayLength() > 0)
                {
                    playersUrl = arr[0].GetString();
                }
                url = BaseUrl(p);
                port = p;
                return true;
            }
            catch { }
            finally { info.Dispose(); }
        }
        return false;
    }

    /// <summary>/api/info с обходом системного прокси (иначе localhost уходит в VPN/прокси).</summary>
    private static JsonDocument? ApiInfo(int port)
    {
        try
        {
            using var handler = new HttpClientHandler { UseProxy = false, Proxy = null };
            using var http = new HttpClient(handler) { Timeout = TimeSpan.FromMilliseconds(1200) };
            var body = http.GetStringAsync(BaseUrl(port) + "api/info").GetAwaiter().GetResult();
            return JsonDocument.Parse(body);
        }
        catch { return null; }
    }

    private static bool TcpProbe(int port, int ms = 400)
    {
        try
        {
            using var client = new TcpClient();
            return client.ConnectAsync(IPAddress.Loopback, port).Wait(ms) && client.Connected;
        }
        catch { return false; }
    }

    /* ---------------- остановка и отчёт ---------------- */

    private static void StopServer()
    {
        try
        {
            if (_server is { HasExited: false }) _server.Kill(entireProcessTree: true);
        }
        catch { }
        try { _logWriter?.Flush(); _logWriter?.Dispose(); } catch { }
        try { _logWriter = null; } catch { }
    }

    private static void WaitForExit()
    {
        try
        {
            Console.CancelKeyPress += (_, _) => StopServer();
            Thread.Sleep(Timeout.Infinite);
        }
        catch { StopServer(); }
    }

    private static string ServerFailureReport()
    {
        var logPath = Path.Combine(Path.GetTempPath(), "emberkeeper-server.log");
        var tail = string.Join(Environment.NewLine, ServerOutput.TakeLast(12));
        if (tail.Length > 1200) tail = tail[^1200..];
        var blob = string.Join("\n", ServerOutput);
        var hint = "";
        if (blob.Contains("port-busy") || blob.Contains("уже занят"))
            hint = "Порт занят: закройте старый EmberKeeper (или его node.exe) и попробуйте снова.\n\n";
        return "Не удалось запустить локальный сервер EmberKeeper.\n\n" +
               hint +
               (string.IsNullOrWhiteSpace(_serverError) ? "" : _serverError + "\n\n") +
               (tail.Length > 0 ? "Вывод сервера:\n" + tail + "\n\n" : "") +
               "Лог: " + logPath + "\n\n" +
               "Что можно сделать:\n" +
               "• переустановите приложение — вероятно, установка неполная;\n" +
               "• проверьте, что антивирус не удалил node.exe из папки приложения;\n" +
               "• запустите EmberKeeper.exe --console в терминале: будет видно причину;\n" +
               "• или откройте index.html в Chrome/Edge — всё, кроме LAN-стола, работает и так.";
    }

    /* ---------------- служебное ---------------- */

    private static int FreePort(int preferred)
    {
        for (var p = preferred; p < preferred + 40; p++)
        {
            if (IsPortFree(p)) return p;
        }
        return preferred;
    }

    /// <summary>
    /// Свободен ли порт по-настоящему. Проверять только 127.0.0.1 нельзя:
    /// на Windows bind на Loopback проходит, даже если порт занят процессом
    /// на 0.0.0.0 — а сервер слушает именно 0.0.0.0.
    /// </summary>
    private static bool IsPortFree(int port)
    {
        try
        {
            var listener = new TcpListener(IPAddress.Any, port);
            listener.Start();
            listener.Stop();
            return true;
        }
        catch { return false; }
    }

    /// <summary>node.exe рядом с приложением (кладёт установщик), иначе из PATH.</summary>
    private static string NodeExe()
    {
        var bundled = Path.Combine(AppContext.BaseDirectory, "node.exe");
        if (File.Exists(bundled)) return bundled;
        var nested = Path.Combine(AppContext.BaseDirectory, "runtime", "node.exe");
        return File.Exists(nested) ? nested : "node";
    }

    private static bool HasNode()
    {
        try
        {
            var psi = new ProcessStartInfo(NodeExe(), "--version")
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
            };
            using var p = Process.Start(psi);
            if (p is null) { _nodeProblem = "node.exe не запускается"; return false; }
            var v = p.StandardOutput.ReadToEnd().Trim();
            p.WaitForExit(4000);
            if (p.ExitCode != 0) { _nodeProblem = $"node.exe вернул код {p.ExitCode}"; return false; }
            var parts = v.TrimStart('v').Split('.');
            var ok = parts.Length > 0 && int.TryParse(parts[0], out var major) && major >= 18;
            if (!ok) _nodeProblem = $"слишком старая версия Node: {v} (нужна 18+)";
            return ok;
        }
        catch (Exception ex) { _nodeProblem = ex.Message; return false; }
    }

    /// <summary>Версия приложения без суффиксов сборки.</summary>

    /* ---------------- обновление ---------------- */

    /// <summary>
    /// Режим --apply-update: скачивает установщик с GitHub, сверяет sha256
    /// (если пришёл), тихо ставит поверх и перезапускает приложение.
    /// Данные кампаний живут в браузере и не затрагиваются.
    /// </summary>
    private static void ApplyUpdate(string[] args)
    {
        string? Arg(string name)
        {
            var hit = args.FirstOrDefault(a => a.StartsWith(name + "=", StringComparison.OrdinalIgnoreCase));
            return hit is null ? null : hit[(name.Length + 1)..];
        }

        void Say(string text)
        {
            try { Console.WriteLine(text); } catch { }
            Info("обновление: " + text);
        }

        string? url = Arg("--update-url");
        string? sha = Arg("--update-sha256");
        string? version = Arg("--update-version");
        // журнал ошибки показываем и сохраняем: если обновление не встало, будет что прислать

        using var progress = new Form
        {
            Text = "EmberKeeper — обновление",
            ClientSize = new Size(500, 150),
            StartPosition = FormStartPosition.CenterScreen,
            FormBorderStyle = FormBorderStyle.FixedDialog,
            MaximizeBox = false, MinimizeBox = false, ShowInTaskbar = true,
            BackColor = Color.FromArgb(25, 20, 16),
            ForeColor = Color.FromArgb(243, 232, 214),
            Icon = LoadIcon(),
        };
        var status = new Label
        {
            Text = "Ожидание…", AutoSize = false, Width = 460, Height = 44,
            Left = 20, Top = 20, ForeColor = Color.FromArgb(203, 185, 162),
        };
        status.Font = new Font("Segoe UI", 10F);
        var bar = new ProgressBar { Left = 20, Top = 78, Width = 460, Height = 16, Style = ProgressBarStyle.Continuous };
        progress.Text = string.IsNullOrWhiteSpace(version) ? "Обновление EmberKeeper" : $"Обновление до {version}";
        progress.Controls.AddRange(new Control[] { status, bar });
        // показываем окно до скачивания: иначе прогресс рисуется в невидимое окно
        progress.Show();
        Application.DoEvents();

        try
        {
            if (string.IsNullOrWhiteSpace(url) ||
                !url.StartsWith("https://github.com/S0AR1NDragon/EmberKeeper/releases/download/", StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("ссылка на установщик не с официального релиза");

            var temp = Path.Combine(Path.GetTempPath(), "emberkeeper-update");
            Directory.CreateDirectory(temp);
            var file = Path.Combine(temp, "EmberKeeper-Setup.exe");

            using var http = new HttpClient { Timeout = TimeSpan.FromMinutes(10) };
            http.DefaultRequestHeaders.UserAgent.ParseAdd("EmberKeeper-Updater");

            using (var resp = http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead).GetAwaiter().GetResult())
            {
                resp.EnsureSuccessStatusCode();
                var total = resp.Content.Headers.ContentLength ?? -1;
                using var src = resp.Content.ReadAsStreamAsync().GetAwaiter().GetResult();
                using var dst = File.Create(file);
                var buffer = new byte[81920];
                long done = 0;
                int read;
                while ((read = src.Read(buffer, 0, buffer.Length)) > 0)
                {
                    dst.Write(buffer, 0, read);
                    done += read;
                    if (total > 0)
                    {
                        var pct = (int)Math.Min(100, done * 100 / total);
                        bar.Value = Math.Max(0, Math.Min(100, pct));
                        status.Text = $"Скачано {done / 1048576} из {total / 1048576} МБ";
                        Application.DoEvents();
                    }
                }
            }

            var size = new FileInfo(file).Length;
            if (size < 20 * 1048576) throw new InvalidOperationException($"файл слишком мал ({size} байт) — вероятно, скачалась ошибка");
            Say($"скачано {size / 1048576} МБ");

            if (!string.IsNullOrWhiteSpace(sha))
            {
                status.Text = "Проверяю целостность…";
                Application.DoEvents();
                using var s2 = File.OpenRead(file);
                var hash = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(s2)).ToLowerInvariant();
                if (!string.Equals(hash, sha!.Trim().ToLowerInvariant(), StringComparison.Ordinal))
                    throw new InvalidOperationException("контрольная сумма не совпала — файл повреждён");
                Say("sha256 совпал");
            }

            status.Text = "Устанавливаю…";
            bar.Value = 100;
            Application.DoEvents();
            var psi = new ProcessStartInfo(file)
            {
                UseShellExecute = true,
                Arguments = "/silent /launch",
            };
            Process.Start(psi);
            Say("установщик запущен");
            progress.Close();
            return;
        }
        catch (Exception ex)
        {
            Say("ошибка: " + ex.Message);
            var errorLog = new StringWriter();
            errorLog.WriteLine("Обновление не удалось: " + ex.Message);
            errorLog.WriteLine();
            errorLog.WriteLine("Скачайте установщик вручную:");
            errorLog.WriteLine(url ?? "https://github.com/S0AR1NDragon/EmberKeeper/releases");
            progress.Close();
            try
            {
                Process.Start(new ProcessStartInfo(
                    "https://github.com/S0AR1NDragon/EmberKeeper/releases")
                { UseShellExecute = true });
            }
            catch { }
            MessageBox.Show(errorLog.ToString(), "EmberKeeper — обновление",
                MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return;
        }
    }

    private static string Version()
    {
        try
        {
            var info = Assembly.GetExecutingAssembly()
                .GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion;
            if (!string.IsNullOrWhiteSpace(info))
            {
                var plus = info.IndexOf('+');
                return plus > 0 ? info[..plus] : info;
            }
            var v = Assembly.GetExecutingAssembly().GetName().Version;
            return v is null ? "0.0.0" : $"{v.Major}.{v.Minor}.{v.Build}";
        }
        catch { return "0.0.0"; }
    }

    private static Icon? LoadIcon()
    {
        try
        {
            var path = Path.Combine(AppContext.BaseDirectory, "app.ico");
            return File.Exists(path) ? new Icon(path) : null;
        }
        catch { return null; }
    }

    private static void Unhandled(string where, Exception? ex)
    {
        Info($"НЕОБРАБОТАНО ({where}): {ex}");
        if (_consoleMode)
        {
            try { Console.Error.WriteLine(ex); } catch { }
            return;
        }
        try
        {
            MessageBox.Show(
                "EmberKeeper столкнулся с ошибкой (" + where + "):\n\n" + ex?.Message +
                "\n\nПодробности: " + Path.Combine(Path.GetTempPath(), "emberkeeper-launch.log"),
                "EmberKeeper", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
        catch { }
    }

    private static void ShowFatal(string text)
    {
        if (_consoleMode)
        {
            Console.Error.WriteLine(text);
            try { Console.Error.WriteLine("\nНажмите Enter, чтобы закрыть…"); Console.ReadLine(); } catch { }
            return;
        }
        MessageBox.Show(text, "EmberKeeper", MessageBoxButtons.OK, MessageBoxIcon.Error);
    }

    /// <summary>Подробный журнал запуска: %TEMP%\emberkeeper-launch.log.</summary>
    private static void Info(string message)
    {
        try
        {
            File.AppendAllText(Path.Combine(Path.GetTempPath(), "emberkeeper-launch.log"),
                $"{DateTime.Now:u}  {message}{Environment.NewLine}");
        }
        catch { }
    }
}
