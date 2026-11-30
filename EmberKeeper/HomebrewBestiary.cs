using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace EmberKeeper;

/// <summary>Свой монстр мастера (личный бестиарий).</summary>
public sealed class HomebrewMonster
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string Name { get; set; } = "";
    public string Size { get; set; } = "";
    public string Type { get; set; } = "Гуманоид";
    public string Cr { get; set; } = "1";
    public int Ac { get; set; } = 12;
    public int Hp { get; set; } = 10;
    public string Speed { get; set; } = "30 футов";
    public string Attacks { get; set; } = "";
    public string Features { get; set; } = "";
    public string Notes { get; set; } = "";

    [JsonIgnore]
    public string Subtitle => string.Join(" · ", new[]
    {
        string.IsNullOrWhiteSpace(Size) ? "" : Size,
        string.IsNullOrWhiteSpace(Type) ? "" : Type,
        string.IsNullOrWhiteSpace(Cr) ? "" : "ОП " + Cr,
    }.Where(x => !string.IsNullOrWhiteSpace(x)));
}

/// <summary>Хранилище личного бестиария активной кампании.</summary>
public static class HomebrewBestiaryStore
{
    private static string PathFile => AppPaths.File("homebrew-bestiary.json");

    public static List<HomebrewMonster> Load()
    {
        try
        {
            if (File.Exists(PathFile))
                return JsonSerializer.Deserialize<List<HomebrewMonster>>(File.ReadAllText(PathFile)) ?? new();
        }
        catch { }
        return new();
    }

    public static void Save(List<HomebrewMonster> list)
    {
        try
        {
            Directory.CreateDirectory(AppPaths.Dir);
            File.WriteAllText(PathFile,
                JsonSerializer.Serialize(list, new JsonSerializerOptions { WriteIndented = true }));
        }
        catch { }
    }
}
