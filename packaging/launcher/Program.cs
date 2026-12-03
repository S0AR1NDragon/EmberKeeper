// ============================================================
// EmberForge · настольное приложение для Windows
// Запускает локальный LAN-сервер (node server.mjs) и открывает
// приложение в окне WebView2. Если node или WebView2 недоступны —
// честно открывает приложение в системном браузере.
// ============================================================

using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace EmberForge;

internal static class Program
{
    private static Process? _server;
    private static int _port = 8080;
    /// <summary>Адрес экрана игроков из /api/info — показываем в заголовке окна.</summary>
    private static string? PlayersUrl;
    private static StreamWriter? _logWriter;
    /// <summary>Почему не удалось поднять сервер — показываем в диалоге, а не только в логе.</summary>
    private static string _serverError = "";
    /// <summary>Первые строки вывода сервера: по ним видно, чего не хватает (например, модуля).</summary>
    private static readonly List<string> ServerOutput = new();

    [STAThread]
    private static void Main(string[] args)
    {
        ApplicationConfiguration.Initialize();
        _consoleMode = args.Any(a => string.Equals(a, "--console", StringComparison.OrdinalIgnoreCase));
        if (_consoleMode)
        {
            // диагностический режим: всё в консоль, без окон
            if (!HasNode())
            {
                ShowFatal("Node не найден: " + _nodeProblem);
                try { Console.WriteLine("\nНажмите Enter, чтобы закрыть…"); Console.ReadLine(); } catch { }
                return;
            }
            if (!StartServer(AppContext.BaseDirectory, out var u))
            {
                ShowFatal(ServerFailureReport());
                try { Console.WriteLine("\nНажмите Enter, чтобы закрыть…"); Console.ReadLine(); } catch { }
                return;
            }
            Console.WriteLine("Сервер работает: " + u);
            Console.WriteLine("Ctrl+C — остановить.");
            WaitForExit();
            StopServer();
            return;
        }

        var baseDir = AppContext.BaseDirectory;
        WriteDebug($"запуск, папка: {baseDir}");
        WriteDebug($"node: {NodeExe()}");

        if (!HasNode())
        {
            ShowFatal(
                "Не найден Node.js — ни рядом с приложением, ни в системе.\n\n" +
                "Установщик EmberForge кладёт node.exe рядом с EmberForge.exe. " +
                "Если файл пропал (например, удалён антивирусом), переустановите приложение " +
                "или скачайте Node.js LTS с https://nodejs.org.\n\n" +
                "Можно и без установки: открыть index.html в Chrome или Edge — " +
                "почти всё работает и так, кроме LAN-стола." +
                (string.IsNullOrWhiteSpace(_nodeProblem) ? "" : "\n\nПричина: " + _nodeProblem));
            return;
        }

        // На компьютере уже может работать EmberForge (или его сервер остался
        // висеть). Второй экземпляр не нужен: подключаемся к живому.
        foreach (var port in new[] { 8080, 8081, 8082, 8083, 8084 })
        {
            var probe = $"http://localhost:{port}/";
            if (IsEmberForge(probe, out var livePlayers))
            {
                WriteDebug($"найден работающий сервер на порту {port} — подключаемся к нему");
                try { RunWindow(probe, string.IsNullOrEmpty(livePlayers) ? null : livePlayers); }
                catch { /* окно не открылось — идём обычным путём */ }
                StopServer();   // свой сервер не поднимали, гасить нечего
                return;
            }
        }

        var started = false;
        var url = "http://localhost:8080/";
        for (var attempt = 0; attempt < 3 && !started; attempt++)
        {
            started = StartServer(baseDir, out var tryUrl);
            if (started) { url = tryUrl; break; }
            // порт занят — следующий свободный найдёт сам FreePort, но иногда
            // его занимают между проверкой и стартом: пробуем ещё раз
            if (attempt < 2) { WriteDebug($"попытка {attempt + 1} не удалась: {_serverError}"); Thread.Sleep(400); }
        }
        if (!started)
        {
            // не оставляем висеть полузапущенный node.exe
            try { if (_server is { HasExited: false }) _server.Kill(entireProcessTree: true); } catch { }
            ShowFatal(ServerFailureReport());
            return;
        }

        try
        {
            RunWindow(url, PlayersUrl);
        }
        catch (Exception ex)
        {
            Log("WebView2 недоступен: " + ex.Message);
            try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); }
            catch (Exception ex2)
            {
                ShowFatal("Не удалось открыть приложение: " + ex2.Message +
                          "\n\nОткройте вручную: " + url);
            }
            WaitForExit();
        }
        finally
        {
            StopServer();
        }
    }

    /* ---------------- окно ---------------- */

    private static void RunWindow(string url, string? playersUrl)
    {
        var form = new Form
        {
            Text = "EmberForge — компаньон мастера D&D 5e" +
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

        var ready = false;
        form.Shown += async (_, _) =>
        {
            try
            {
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
                web.CoreWebView2.Navigate(url);
                ready = true;
            }
            catch (Exception ex)
            {
                Log("WebView2: " + ex.Message);
                form.BeginInvoke(() =>
                {
                    try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); }
                    catch { }
                    form.Close();
                });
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

        Application.Run(form);

        if (!ready) { /* окно закрылось до готовности WebView2 — не падаем */ }
    }

    /* ---------------- сервер ---------------- */

    private static bool StartServer(string baseDir, out string url)
    {
        url = "http://localhost:8080/";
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
        url = $"http://localhost:{_port}/";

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
        WriteDebug($"старт: {NodeExe()} {serverJs} --port {_port} (cwd={baseDir})");

        try { _server = Process.Start(psi); }
        catch (Exception ex)
        {
            _serverError = "node.exe не запускается: " + ex.Message;
            Log("старт сервера: " + ex.Message);
            return false;
        }
        if (_server is null) { _serverError = "node.exe не запускается."; return false; }

        var logPath = Path.Combine(Path.GetTempPath(), "emberforge-server.log");
        StreamWriter? log = null;
        try
        {
            log = new StreamWriter(logPath, append: false) { AutoFlush = true };
            var writer = log;   // захватываем локально: при сбое _logWriter не станет null в обработчике
            _server.OutputDataReceived += (_, e) =>
            {
                if (e.Data is null) return;
                try { writer.WriteLine(e.Data); } catch { }
                if (ServerOutput.Count < 40) ServerOutput.Add(e.Data);
                // первая строка в --quiet режиме: {"ready":true,"players":[...]}
                if (PlayersUrl is null && e.Data.StartsWith('{') && e.Data.Contains("\"players\""))
                {
                    try
                    {
                        using var doc = System.Text.Json.JsonDocument.Parse(e.Data);
                        var arr = doc.RootElement.GetProperty("players");
                        if (arr.GetArrayLength() > 0)
                            PlayersUrl = arr[0].GetString();
                    }
                    catch { }
                }
            };
            _server.ErrorDataReceived += (_, e) =>
            {
                if (e.Data is null) return;
                try { writer.WriteLine("ERR " + e.Data); } catch { }
                if (ServerOutput.Count < 40) ServerOutput.Add("ERR " + e.Data);
            };
            _server.BeginOutputReadLine();
            _server.BeginErrorReadLine();
        }
        catch { }
        _logWriter = log;

        // ждём, пока сервер ответит (до 20 с: холодный старт и антивирус бывают медленными)
        for (var i = 0; i < 200; i++)
        {
            if (_server.HasExited)
            {
                _serverError = $"Сервер завершился с кодом {_server.ExitCode}.";
                return false;
            }
            try
            {
                using var http = new HttpClient { Timeout = TimeSpan.FromMilliseconds(400) };
                var res = http.GetAsync(url + "api/info").GetAwaiter().GetResult();
                if (res.IsSuccessStatusCode)
                {
                    if (PlayersUrl is null)
                    {
                        try
                        {
                            var body = res.Content.ReadAsStringAsync().GetAwaiter().GetResult();
                            using var doc = System.Text.Json.JsonDocument.Parse(body);
                            var ips = doc.RootElement.GetProperty("ips");
                            if (ips.GetArrayLength() > 0)
                            {
                                var addr = ips[0].GetProperty("address").GetString();
                                PlayersUrl = $"http://{addr}:{_port}/player.html";
                            }
                        }
                        catch { }
                    }
                    return true;
                }
            }
            catch { }
            Thread.Sleep(100);
        }
        _serverError = "Сервер не ответил за 20 секунд.";
        return false;
    }

    /// <summary>Понятный отчёт: что случилось, где лог и как запустить вручную.</summary>
    private static string ServerFailureReport()
    {
        var logPath = Path.Combine(Path.GetTempPath(), "emberforge-server.log");
        var tail = string.Join(Environment.NewLine, ServerOutput.TakeLast(12));
        if (tail.Length > 1200) tail = tail[^1200..];
        var hint = "";
        var blob = string.Join("\n", ServerOutput);
        if (blob.Contains("port-busy") || blob.Contains("уже занят")) hint = "Порт занят: закройте старый EmberForge (или его node.exe) и попробуйте снова.\n\n";
        return "Не удалось запустить локальный сервер EmberForge.\n\n" +
               hint +
               (string.IsNullOrWhiteSpace(_serverError) ? "" : _serverError + "\n\n") +
               (tail.Length > 0 ? "Вывод сервера:\n" + tail + "\n\n" : "") +
               "Лог: " + logPath + "\n\n" +
               "Что можно сделать:\n" +
               "• переустановите приложение — вероятно, установка неполная;\n" +
               "• проверьте, что антивирус не удалил node.exe из папки приложения;\n" +
               "• или откройте index.html в Chrome/Edge — всё, кроме LAN-стола, работает и так.";
    }

    private static void StopServer()
    {
        try
        {
            if (_server is { HasExited: false }) _server.Kill(entireProcessTree: true);
        }
        catch { }
        try { _logWriter?.Flush(); _logWriter?.Dispose(); } catch { }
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

    /// <summary>Живой ли это сервер EmberForge: /api/info отвечает и называет себя emberforge.</summary>
    private static bool IsEmberForge(string baseUrl, out string playersUrl)
    {
        playersUrl = "";
        try
        {
            using var http = new HttpClient { Timeout = TimeSpan.FromMilliseconds(700) };
            var body = http.GetStringAsync(baseUrl + "api/info").GetAwaiter().GetResult();
            using var doc = System.Text.Json.JsonDocument.Parse(body);
            var root = doc.RootElement;
            if (!root.TryGetProperty("app", out var app) || app.GetString() != "emberforge") return false;
            try
            {
                var port = new Uri(baseUrl).Port;
                if (root.TryGetProperty("ips", out var ips) && ips.GetArrayLength() > 0)
                {
                    var addr = ips[0].GetProperty("address").GetString();
                    if (!string.IsNullOrEmpty(addr)) playersUrl = $"http://{addr}:{port}/app";
                }
            }
            catch { }
            return true;
        }
        catch { return false; }
    }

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
        // установщик распаковывает приложение в ту же папку, что и лаунчер,
        // поэтому проверяем и подпапку на случай ручной раскладки
        var nested = Path.Combine(AppContext.BaseDirectory, "runtime", "node.exe");
        return File.Exists(nested) ? nested : "node";
    }

    private static string _nodeProblem = "";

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
            // нужен Node 18+
            var parts = v.TrimStart('v').Split('.');
            var ok = parts.Length > 0 && int.TryParse(parts[0], out var major) && major >= 18;
            if (!ok) _nodeProblem = $"слишком старая версия Node: {v} (нужна 18+)";
            return ok;
        }
        catch (Exception ex) { _nodeProblem = ex.Message; return false; }
    }

    /* ---------------- прочее ---------------- */

    private static Icon? LoadIcon()
    {
        try
        {
            var path = Path.Combine(AppContext.BaseDirectory, "app.ico");
            return File.Exists(path) ? new Icon(path) : null;
        }
        catch { return null; }
    }

    private static bool Has(string[] args, string flag) =>
        args.Any(a => string.Equals(a, flag, StringComparison.OrdinalIgnoreCase));

    private static bool _consoleMode;

    private static void ShowFatal(string text)
    {
        if (_consoleMode)
        {
            Console.Error.WriteLine(text);
            return;
        }
        MessageBox.Show(text, "EmberForge", MessageBoxButtons.OK, MessageBoxIcon.Error);
    }

    /// <summary>Подробный журнал запуска: %TEMP%\emberforge-launch.log (удобно для поддержки).</summary>
    private static void WriteDebug(string message)
    {
        try
        {
            File.AppendAllText(Path.Combine(Path.GetTempPath(), "emberforge-launch.log"),
                $"{DateTime.Now:u}  {message}{Environment.NewLine}");
        }
        catch { }
    }

    private static void Log(string message)
    {
        try
        {
            File.AppendAllText(Path.Combine(Path.GetTempPath(), "emberforge.log"),
                $"{DateTime.Now:u}  {message}{Environment.NewLine}");
        }
        catch { }
    }
}
