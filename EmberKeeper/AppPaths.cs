using System;
using System.IO;

namespace EmberKeeper;

/// <summary>
/// Каталог данных активной кампании. Все кампании лежат в campaigns\{id} рядом с exe.
/// Переменная EMBERKEEPER_DATA_DIR позволяет увести данные в сторону (тесты).
/// </summary>
public static class AppPaths
{
    public static string Dir { get; private set; } = "";

    public static string BaseDir => AppContext.BaseDirectory;

    public static string CampaignsRoot => Path.Combine(BaseDir, "campaigns");

    private static bool _initialized;

    public static void Initialize()
    {
        if (_initialized) return;
        _initialized = true;
        Dir = Resolve();
        try { Directory.CreateDirectory(Dir); } catch { }
    }

    private static string Resolve()
    {
        var custom = Environment.GetEnvironmentVariable("EMBERKEEPER_DATA_DIR")
                     ?? Environment.GetEnvironmentVariable("DM_DATA_DIR");
        if (!string.IsNullOrWhiteSpace(custom))
        {
            try { Directory.CreateDirectory(custom); return custom; }
            catch { }
        }

        var legacy = Path.Combine(BaseDir, "campaign");
        if (IsWritable(CampaignsRoot))
            return CampaignManager.Initialize(CampaignsRoot, legacy);

        var fallbackRoot = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "EmberKeeper", "campaigns");
        try { Directory.CreateDirectory(fallbackRoot); } catch { }
        return CampaignManager.Initialize(fallbackRoot, legacy);
    }

    private static bool IsWritable(string dir)
    {
        try
        {
            Directory.CreateDirectory(dir);
            var probe = Path.Combine(dir, ".write-probe");
            System.IO.File.WriteAllText(probe, "ok");
            System.IO.File.Delete(probe);
            return true;
        }
        catch { return false; }
    }

    public static string File(string name) => Path.Combine(Dir, name);
}
