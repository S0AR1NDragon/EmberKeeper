using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;

namespace EmberKeeper;

/// <summary>Описание кампании (набор карт, сцен, героев, НПС и настроек).</summary>
public sealed class CampaignInfo
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "Кампания";
    public string Created { get; set; } = DateTime.Today.ToString("yyyy-MM-dd");
}

internal sealed class CampaignRegistry
{
    public List<CampaignInfo> List { get; set; } = new();
    public string Active { get; set; } = "";
}

/// <summary>Управление кампаниями: создание, переименование, переключение, удаление.</summary>
public static class CampaignManager
{
    private static string _root = "";
    private static CampaignRegistry _registry = new();

    public static string Root => _root;

    public static IReadOnlyList<CampaignInfo> All => _registry.List;

    public static CampaignInfo? Active =>
        _registry.List.FirstOrDefault(c => c.Id == _registry.Active) ?? _registry.List.FirstOrDefault();

    private static string RegistryPath => Path.Combine(_root, "campaigns.json");

    /// <summary>Инициализация папки кампаний + перенос старой одиночной папки campaign.</summary>
    public static string Initialize(string root, string legacyDir)
    {
        _root = root;
        try { Directory.CreateDirectory(root); } catch { }

        _registry = Load();
        if (_registry.List.Count == 0)
        {
            var info = new CampaignInfo { Id = NewId("campaign"), Name = "Моя кампания" };
            Directory.CreateDirectory(DirOf(info.Id));
            if (Directory.Exists(legacyDir))
            {
                try { CopyDir(legacyDir, DirOf(info.Id)); } catch { }
            }
            _registry.List.Add(info);
            _registry.Active = info.Id;
            Save();
        }

        if (string.IsNullOrEmpty(_registry.Active) || _registry.List.All(c => c.Id != _registry.Active))
            _registry.Active = _registry.List[0].Id;

        var dir = DirOf(_registry.Active);
        try { Directory.CreateDirectory(dir); } catch { }
        return dir;
    }

    private static string DirOf(string id) => Path.Combine(_root, id);

    public static string DirOfCampaign(string id) => DirOf(id);

    private static CampaignRegistry Load()
    {
        try
        {
            if (File.Exists(RegistryPath))
            {
                var r = JsonSerializer.Deserialize<CampaignRegistry>(File.ReadAllText(RegistryPath));
                if (r != null) return r;
            }
        }
        catch { }
        return new CampaignRegistry();
    }

    private static void Save()
    {
        try
        {
            Directory.CreateDirectory(_root);
            File.WriteAllText(RegistryPath, JsonSerializer.Serialize(_registry,
                new JsonSerializerOptions { WriteIndented = true }));
        }
        catch { }
    }

    private static string NewId(string baseName)
    {
        var safe = new string(baseName.Where(char.IsLetterOrDigit).ToArray());
        if (safe.Length == 0) safe = "campaign";
        return safe + "-" + DateTime.Now.ToString("yyyyMMdd-HHmmss");
    }

    public static CampaignInfo Create(string name)
    {
        var info = new CampaignInfo { Id = NewId("c"), Name = string.IsNullOrWhiteSpace(name) ? "Новая кампания" : name.Trim() };
        Directory.CreateDirectory(DirOf(info.Id));
        _registry.List.Add(info);
        _registry.Active = info.Id;
        Save();
        return info;
    }

    public static void Rename(string id, string name)
    {
        var c = _registry.List.FirstOrDefault(x => x.Id == id);
        if (c == null || string.IsNullOrWhiteSpace(name)) return;
        c.Name = name.Trim();
        Save();
    }

    public static bool Delete(string id)
    {
        if (_registry.List.Count <= 1) return false;
        var c = _registry.List.FirstOrDefault(x => x.Id == id);
        if (c == null) return false;
        _registry.List.Remove(c);
        if (_registry.Active == id) _registry.Active = _registry.List[0].Id;
        Save();
        try { Directory.Delete(DirOf(id), true); } catch { }
        return true;
    }

    public static void SetActive(string id)
    {
        if (_registry.List.All(c => c.Id != id)) return;
        _registry.Active = id;
        Save();
    }

    private static void CopyDir(string from, string to)
    {
        Directory.CreateDirectory(to);
        foreach (var f in Directory.GetFiles(from))
            File.Copy(f, Path.Combine(to, Path.GetFileName(f)), true);
        foreach (var d in Directory.GetDirectories(from))
            CopyDir(d, Path.Combine(to, Path.GetFileName(d)));
    }

    public static string ActiveName => Active?.Name ?? "Кампания";
}
