using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;

namespace EmberKeeper;

/// <summary>Статы монстра из статьи бестиария (оба формата статблока).</summary>
public sealed record BestiaryStat(
    string Name, string Edition, string Cr, string MType,
    int Hp, int Ac, int Init, string Extra);

public static class BestiaryData
{
    public static IEnumerable<LibEntry> Entries(string edition)
    {
        try { return DataStore.Load(edition, "bestiary"); }
        catch { return Array.Empty<LibEntry>(); }
    }

    public static BestiaryStat? Find(string name, string? edition = null)
    {
        var editions = edition == "2014" ? new[] { "2014", "2024" } : new[] { "2024", "2014" };
        foreach (var ed in editions)
        {
            var list = Entries(ed).ToList();
            var e = list.FirstOrDefault(x => string.Equals(x.N, name, StringComparison.OrdinalIgnoreCase))
                    ?? list.FirstOrDefault(x => x.N.StartsWith(name, StringComparison.OrdinalIgnoreCase));
            if (e == null) continue;

            var text = (e.H ?? "") + "\n" + string.Join("\n", e.P ?? new List<string>());
            string ac = Rx(text, @"Класс (?:Защиты|Доспеха)\s*:?\s*(\d+)");
            string hp = StatValue(text, @"Хиты\s*:?\s*(\d+)\s*(\([^)]*\))");
            if (string.IsNullOrWhiteSpace(hp)) hp = Rx(text, @"Хиты\s*:?\s*(\d+)");
            string init = Rx(text, @"Инициатива\s*:?\s*([+\-\u2212]?\d+)");
            int initVal = ParseInt(init);
            if (initVal == 0 && !text.Contains("Инициатива", StringComparison.OrdinalIgnoreCase))
            {
                var agi = Regex.Match(text, @"Лов\s*\d+\s*\(\s*([+\-\u2212]?\d*)\s*\)", RegexOptions.IgnoreCase);
                if (agi.Success) initVal = ParseInt(agi.Groups[1].Value.Replace('\u2212', '-'));
            }
            int hpVal = ParseInt(hp);
            int acVal = ParseInt(ac);
            string extra = "";
            var mHp = Regex.Match(text, @"Хиты\s*:?\s*(\d+)\s*\(([^)]*)\)", RegexOptions.IgnoreCase);
            if (mHp.Success) extra = "Хиты: " + mHp.Groups[1].Value + " (" + mHp.Groups[2].Value.Trim() + ")";

            return new BestiaryStat(e.N, ed, (e.Cr ?? "").Trim(), (e.Mt ?? "").Trim(),
                hpVal, acVal, initVal, extra);
        }
        return null;
    }

    public static string NormalizeCr(string? cr)
    {
        var c = (cr ?? "").Trim().Replace(',', '.').Replace('½', ' ');
        if (string.IsNullOrEmpty(c)) return "";
        if (c.Contains('/'))
        {
            var parts = c.Split('/');
            if (parts.Length == 2 && double.TryParse(parts[0], out var a) && double.TryParse(parts[1], out var b) && b != 0)
                return (a / b).ToString("0.###", System.Globalization.CultureInfo.InvariantCulture);
        }
        return c;
    }

    public static double CrValue(string? cr)
    {
        var c = NormalizeCr(cr);
        return double.TryParse(c, System.Globalization.NumberStyles.Float,
            System.Globalization.CultureInfo.InvariantCulture, out var v) ? v : -1;
    }

    public static int XpForCr(double cr)
    {
        // стандартная таблица опыта за монстра (5e)
        var table = new (double Cr, int Xp)[]
        {
            (0, 10), (0.125, 25), (0.25, 50), (0.5, 100), (1, 200), (2, 450), (3, 700),
            (4, 1100), (5, 1800), (6, 2300), (7, 2900), (8, 3900), (9, 5000), (10, 5900),
            (11, 7200), (12, 8400), (13, 10000), (14, 11500), (15, 13000), (16, 15000),
            (17, 18000), (18, 20000), (19, 22000), (20, 25000), (21, 33000), (22, 41000),
            (23, 50000), (24, 62000), (25, 75000), (26, 90000), (27, 105000), (28, 120000),
            (29, 135000), (30, 155000),
        };
        double best = 0; int xp = 0;
        foreach (var (c, x) in table) { if (c <= cr + 0.001) { best = c; xp = x; } }
        return xp;
    }

    private static int ParseInt(string s)
    {
        s = (s ?? "").Replace('\u2212', '-').Trim();
        var m = Regex.Match(s, @"[-+]?\d+");
        return m.Success && int.TryParse(m.Value, out var v) ? v : 0;
    }

    private static string Rx(string text, string pattern)
    {
        try
        {
            var m = Regex.Match(text, pattern, RegexOptions.IgnoreCase);
            return m.Success ? m.Groups[1].Value.Trim() : "";
        }
        catch { return ""; }
    }

    private static string StatValue(string text, string pattern)
    {
        try
        {
            var m = Regex.Match(text, pattern, RegexOptions.IgnoreCase | RegexOptions.Singleline);
            if (!m.Success) return "";
            return m.Groups.Count > 2 && m.Groups[2].Success && !string.IsNullOrWhiteSpace(m.Groups[2].Value)
                ? m.Groups[1].Value.Trim() + " " + m.Groups[2].Value.Trim()
                : m.Groups[1].Value.Trim();
        }
        catch { return ""; }
    }
}
