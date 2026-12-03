// ============================================================
// EmberKeeper · установщик для Windows (x64)
// Один exe: распаковывает встроенный payload.zip в папку пользователя,
// создаёт ярлыки, регистрирует деинсталлятор в «Программы и компоненты».
// Без внешних зависимостей: чистый .NET + Win32.
// ============================================================

using System.Diagnostics;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.Json;

namespace EmberKeeperSetup;

internal static class Program
{
    private const string AppName = "EmberKeeper";
    // версия сборки (dotnet -p:Version=…) — её видит «Программы и компоненты»;
    // константа осталась запасной на случай запуска без свойства
    private static readonly string Version = BuildVersion();

    private static string BuildVersion()
    {
        try
        {
            var info = System.Reflection.Assembly.GetExecutingAssembly()
                .GetCustomAttribute<System.Reflection.AssemblyInformationalVersionAttribute>()?.InformationalVersion;
            if (!string.IsNullOrWhiteSpace(info))
            {
                var plus = info.IndexOf('+');
                var clean = plus > 0 ? info[..plus] : info;
                var parts = clean.Split('.');
                return parts.Length > 3 ? string.Join('.', parts[..3]) : clean;
            }
        }
        catch { }
        return "1.0.0";
    }

    private const string Publisher = "EmberKeeper";
    private const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\EmberKeeper";

    // ---- Win32 ----
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int MessageBoxW(IntPtr hWnd, string text, string caption, uint type);

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    private static extern int SHCreateDirectoryExW(IntPtr hwnd, string path, IntPtr sa);

    private const uint MB_OK = 0x0;
    private const uint MB_OKCANCEL = 0x1;
    private const uint MB_YESNO = 0x4;
    private const uint MB_ICONERROR = 0x10;
    private const uint MB_ICONINFORMATION = 0x40;
    private const uint MB_YESNO_QUESTION = MB_YESNO | 0x20;

    private static bool _silent;

    private static int Main(string[] args)
    {
        try
        {
            _silent = Has(args, "/silent") || Has(args, "/S");
            var dir = Value(args, "/dir=") ?? DefaultDir();

            if (Has(args, "/uninstall"))
            {
                Uninstall(dir);
                return 0;
            }

            Install(dir, Value(args, "/launch") != "never");
            return 0;
        }
        catch (Exception ex)
        {
            Log("ошибка: " + ex);
            if (!_silent)
                Say("Не удалось установить EmberKeeper:\n\n" + ex.Message, MB_OK | MB_ICONERROR);
            return 1;
        }
    }

    /* ---------------- установка ---------------- */

    private static void Install(string dir, bool launch)
    {
        if (!_silent)
        {
            var answer = Say(
                "EmberKeeper — компаньон мастера D&D 5e.\n\n" +
                $"Установить в папку:\n{dir}\n\n" +
                "Приложение займёт около 40 МБ. Данные кампаний хранятся " +
                "в браузере и при обновлении не удаляются.",
                MB_YESNO_QUESTION);
            if (answer != 6) return; // IDYES
        }

        ShimCreateDir(dir);

        // Без этого распаковка поверх запущенного приложения молча не могла
        // перезаписать занятые файлы: установка «проходила», а интерфейс
        // оставался старым. Гасим только процессы из этой папки.
        KillRunning(dir);
        Thread.Sleep(400);

        var payload = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip")
            ?? throw new InvalidOperationException("в установщике нет payload.zip — сборка неполная");

        Log($"распаковка в {dir}");
        ZipFile.ExtractToDirectory(payload, dir, overwriteFiles: true);

        var exe = Path.Combine(dir, "EmberKeeper.exe");
        if (!File.Exists(exe))
            throw new InvalidOperationException("после распаковки нет EmberKeeper.exe");

        // файлы могли остаться от прошлой версии, если приложение не закрылось:
        // сверяем версию распакованного приложения с версией этого установщика
        var installedPkg = Path.Combine(dir, "package.json");
        if (File.Exists(installedPkg))
        {
            try
            {
                using var pkg = JsonDocument.Parse(File.ReadAllText(installedPkg));
                var got = pkg.RootElement.TryGetProperty("version", out var vv) ? vv.GetString() : null;
                if (!string.IsNullOrEmpty(got) && got != Version)
                    throw new InvalidOperationException(
                        $"в папке остались файлы {got}, ожидалась {Version}: закройте EmberKeeper и запустите установщик снова");
            }
            catch (JsonException) { /* нет версии в файле — не блокируем установку */ }
        }

        var startMenu = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.StartMenu), "Programs");
        var desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);

        TryLink(Path.Combine(desktop, "EmberKeeper.lnk"), exe, dir);
        TryLink(Path.Combine(startMenu, "EmberKeeper.lnk"), exe, dir);
        TryLink(Path.Combine(startMenu, "Удалить EmberKeeper.lnk"),
            Path.Combine(dir, "EmberKeeperSetup.exe"), dir, "/uninstall");

        WriteRegistry(dir, exe);
        InstallPlayer(dir, startMenu);

        Log("установка завершена");
        if (!_silent)
        {
            Say("EmberKeeper установлен.\n\n" +
                "Запустится локальный сервер и откроется браузер: " +
                "в нём живёт карта, инициатива и библиотека.\n\n" +
                "Для игроков: «Стол» → «LAN» покажет адрес и код приглашения.",
                MB_OK | MB_ICONINFORMATION);
        }

        if (launch)
        {
            try { Process.Start(new ProcessStartInfo(exe) { UseShellExecute = true }); }
            catch (Exception ex) { Log("не удалось запустить: " + ex.Message); }
        }
    }

    /* ---------------- удаление ---------------- */

    private static void Uninstall(string dir)
    {
        if (!_silent)
        {
            var answer = Say(
                "Удалить EmberKeeper?\n\n" +
                "Само приложение будет стёрто. Данные кампаний останутся в браузере — " +
                "их можно удалить в настройках приложения.",
                MB_YESNO_QUESTION);
            if (answer != 6) return;
        }

        KillRunning();
        SafeDelete(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "EmberKeeper.lnk"));
        var startMenu = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.StartMenu), "Programs");
        SafeDelete(Path.Combine(startMenu, "EmberKeeper.lnk"));
        SafeDelete(Path.Combine(startMenu, "Удалить EmberKeeper.lnk"));
        SafeDelete(Path.Combine(startMenu, "EmberKeeper Player.lnk"));

        try { Microsoft.Win32.Registry.CurrentUser.DeleteSubKeyTree(UninstallKey, false); }
        catch (Exception ex) { Log("реестр: " + ex.Message); }

        // само приложение удаляем последним: exe установщика лежит в той же папке,
        // поэтому копируем себя в temp и запускаем оттуда
        try
        {
            var self = Environment.ProcessPath ?? throw new InvalidOperationException("нет пути к себе");
            var tmp = Path.Combine(Path.GetTempPath(), "EmberKeeperSetup-uninstall.exe");
            File.Copy(self, tmp, true);
            Process.Start(new ProcessStartInfo(tmp, $"/silent /nolaunch /dir=\"{dir}\"")
            {
                UseShellExecute = false,
                CreateNoWindow = true,
            });
            Environment.Exit(0);
        }
        catch (Exception ex)
        {
            Log("финальная зачистка: " + ex.Message);
            TryDeleteDir(dir);
        }

        if (!_silent) Say("EmberKeeper удалён.", MB_OK | MB_ICONINFORMATION);
    }

    /* ---------------- ярлыки и реестр ---------------- */

    private static void TryLink(string lnkPath, string target, string workDir, string arguments = "")
    {
        try
        {
            var shellType = Type.GetTypeFromProgID("WScript.Shell")
                ?? throw new InvalidOperationException("нет WScript.Shell");
            dynamic shell = Activator.CreateInstance(shellType)!;
            dynamic link = shell.CreateShortcut(lnkPath);
            link.TargetPath = target;
            link.WorkingDirectory = workDir;
            link.Arguments = arguments;
            link.Description = AppName;
            link.Save();
        }
        catch (Exception ex)
        {
            Log($"ярлык {lnkPath}: {ex.Message}");
        }
    }

    private static void WriteRegistry(string dir, string exe)
    {
        try
        {
            using var key = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(UninstallKey);
            key.SetValue("DisplayName", AppName);
            key.SetValue("DisplayVersion", Version);
            key.SetValue("Publisher", Publisher);
            key.SetValue("InstallLocation", dir);
            key.SetValue("DisplayIcon", exe);
            key.SetValue("UninstallString", $"\"{Path.Combine(dir, "EmberKeeperSetup.exe")}\" /uninstall");
            key.SetValue("QuietUninstallString", $"\"{Path.Combine(dir, "EmberKeeperSetup.exe")}\" /silent /uninstall");
            key.SetValue("NoModify", 1, Microsoft.Win32.RegistryValueKind.DWord);
            key.SetValue("NoRepair", 1, Microsoft.Win32.RegistryValueKind.DWord);
            var size = DirSize(dir) / 1024;
            key.SetValue("EstimatedSize", (int)size, Microsoft.Win32.RegistryValueKind.DWord);
        }
        catch (Exception ex)
        {
            Log("реестр: " + ex.Message);
        }
    }

    /* ---------------- player-ярлык для телефонов ---------------- */

    private static void InstallPlayer(string dir, string startMenu)
    {
        try
        {
            // LAN-раздача для игроков: server.mjs уже внутри payload
            var server = Path.Combine(dir, "server.mjs");
            if (!File.Exists(server)) return;
            var lnk = Path.Combine(startMenu, "EmberKeeper Player.lnk");
            TryLink(lnk, "cmd.exe", dir, "/c node server.mjs --open-player");
        }
        catch (Exception ex) { Log("player: " + ex.Message); }
    }

    /* ---------------- утилиты ---------------- */

    private static string DefaultDir() =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "EmberKeeper");

    private static void ShimCreateDir(string dir)
    {
        try { SHCreateDirectoryExW(IntPtr.Zero, dir, IntPtr.Zero); }
        catch { Directory.CreateDirectory(dir); }
        Directory.CreateDirectory(dir);
    }

    private static bool Has(string[] args, string flag) =>
        args.Any(a => string.Equals(a, flag, StringComparison.OrdinalIgnoreCase));

    private static string? Value(string[] args, string prefix) =>
        args.FirstOrDefault(a => a.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))?[prefix.Length..];

    private static int Say(string text, uint type) => MessageBoxW(IntPtr.Zero, text, AppName, type);

    private static void SafeDelete(string path)
    {
        try { if (File.Exists(path)) File.Delete(path); } catch (Exception ex) { Log($"удаление {path}: {ex.Message}"); }
    }

    private static void TryDeleteDir(string dir)
    {
        try { if (Directory.Exists(dir)) Directory.Delete(dir, true); }
        catch (Exception ex) { Log("папка: " + ex.Message); }
    }

    private static void KillRunning(string? onlyFromDir = null)
    {
        foreach (var name in new[] { "EmberKeeper", "node" })
        {
            try
            {
                foreach (var p in Process.GetProcessesByName(name))
                {
                    try
                    {
                        var path = p.MainModule?.FileName;
                        var ours = path?.Contains("EmberKeeper", StringComparison.OrdinalIgnoreCase) == true;
                        // при обновлении трогаем только процессы из папки установки:
                        // чужой node (другие программы) останавливать нельзя
                        if (ours && onlyFromDir is not null && path is not null &&
                            !path.StartsWith(onlyFromDir, StringComparison.OrdinalIgnoreCase)) ours = false;
                        if (ours) p.Kill(true);
                    }
                    catch { /* нет прав на модуль — пропускаем */ }
                }
            }
            catch { }
        }
    }

    private static long DirSize(string dir)
    {
        try
        {
            return Directory.EnumerateFiles(dir, "*", SearchOption.AllDirectories)
                .Sum(f => new FileInfo(f).Length);
        }
        catch { return 0; }
    }

    private static void Log(string message)
    {
        try
        {
            var path = Path.Combine(Path.GetTempPath(), "EmberKeeperSetup.log");
            File.AppendAllText(path, $"{DateTime.Now:u}  {message}{Environment.NewLine}");
        }
        catch { }
    }
}
