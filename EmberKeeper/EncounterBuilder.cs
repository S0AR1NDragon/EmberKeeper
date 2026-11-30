using System;
using System.Collections.Generic;
using System.Linq;

namespace EmberKeeper;

/// <summary>Настройки генерации стычки, выбираются до генерации.</summary>
public sealed class EncounterConfig
{
    public string Difficulty { get; set; } = "Средне";
    public string Composition { get; set; } = "Несколько средних";
    public string Placement { get; set; } = "Окружают";
    public string Landscape { get; set; } = "По местности";
    public bool CreateMap { get; set; } = true;

    public EncounterConfig Copy() => new()
    {
        Difficulty = Difficulty, Composition = Composition, Placement = Placement,
        Landscape = Landscape, CreateMap = CreateMap,
    };
}

public static partial class RandomTables
{
    public static readonly string[] Difficulties = { "Легко", "Средне", "Сложно", "Смертельно" };
    public static readonly string[] Compositions = { "Один сильный", "Несколько средних", "Много мелких", "Смешанно" };
    public static readonly string[] Placements = { "Окружают", "Преследуют", "Встали на пути", "Засада", "Случайно" };
    public static readonly string[] Landscapes = { "По местности", "Лес", "Поле", "Подземелье", "Дом", "Подвал", "Пещера" };

    /// <summary>Порог опыта на одного персонажа (PHB/MM): [уровень][сложность].</summary>
    private static readonly int[][] XPThresholds =
    {
        new[] { 0, 0, 0, 0 },          // 0 — заглушка
        new[] { 25, 50, 75, 100 },      // 1
        new[] { 50, 100, 150, 200 },
        new[] { 75, 150, 225, 400 },
        new[] { 125, 250, 375, 500 },
        new[] { 250, 500, 750, 1100 },
        new[] { 300, 600, 900, 1400 },
        new[] { 350, 750, 1100, 1700 },
        new[] { 450, 900, 1400, 2100 },
        new[] { 550, 1100, 1600, 2400 },
        new[] { 600, 1200, 1900, 2800 },
        new[] { 800, 1600, 2400, 3600 },
        new[] { 1000, 2000, 3000, 4500 },
        new[] { 1100, 2200, 3400, 5100 },
        new[] { 1250, 2500, 3800, 5700 },
        new[] { 1400, 2800, 4300, 6400 },
        new[] { 1600, 3200, 4800, 7200 },
        new[] { 2000, 3900, 5900, 8800 },
        new[] { 2100, 4200, 6300, 9500 },
        new[] { 2400, 4900, 7300, 10900 },
        new[] { 2800, 5700, 8500, 12700 },
    };

    private static int DifficultyIndex(string d) => d switch
    {
        "Легко" => 0, "Средне" => 1, "Сложно" => 2, "Смертельно" => 3, _ => 1,
    };

    private static int ThresholdFor(int level, int diff)
    {
        level = Math.Clamp(level, 1, 20);
        return XPThresholds[level][Math.Clamp(diff, 0, 3)];
    }

    /// <summary>Партия: герои текущей кампании (если нет — 4 героя 3 уровня).</summary>
    public static (int Count, int AvgLevel) Party()
    {
        try
        {
            var heroes = HeroStore.Load();
            if (heroes.Count > 0)
            {
                int sum = 0, n = 0;
                foreach (var h in heroes)
                {
                    if (int.TryParse((h.Level ?? "").Trim(), out var lv) && lv > 0) { sum += Math.Clamp(lv, 1, 20); n++; }
                }
                if (n > 0) return (heroes.Count, Math.Max(1, sum / n));
            }
        }
        catch { }
        return (4, 3);
    }

    private static readonly Dictionary<string, string[]> LandscapeTypes = new()
    {
        ["Лес"] = new[] { "Зверь", "Растение", "Фей", "Гуманоид", "Великан" },
        ["Поле"] = new[] { "Зверь", "Гуманоид", "Великан", "Растение" },
        ["Подземелье"] = new[] { "Нежить", "Аберрация", "Исчадие", "Конструкт", "Слизь" },
        ["Дом"] = new[] { "Гуманоид", "Нежить", "Аберрация" },
        ["Подвал"] = new[] { "Нежить", "Аберрация", "Слизь", "Зверь" },
        ["Пещера"] = new[] { "Аберрация", "Элементаль", "Нежить", "Зверь", "Великан" },
    };

    private static readonly string[] GenericTwists =
    {
        "враги явно кого-то ждут и не начинают первыми",
        "на земле свежие следы — сюда пришли недавно",
        "в воздухе пахнет гарью и железом",
        "у одного из противников знак, который герои уже где-то видели",
    };

    private static string ColorFor(string mtype) => mtype switch
    {
        "Нежить" => "#5a5f6b",
        "Зверь" => "#4d5a3c",
        "Растение" => "#3f6b3f",
        "Гуманоид" => "#7c2a2c",
        "Великан" => "#8a5a32",
        "Аберрация" => "#5c3d6e",
        "Исчадие" => "#7a2230",
        "Элементаль" => "#2f5f7a",
        "Конструкт" => "#6b6b63",
        "Слизь" => "#4a6b3a",
        "Фей" => "#2f6b5f",
        "Дракон" => "#7a4a1f",
        _ => "#7c2a2c",
    };

    private sealed class Candidate
    {
        public string Name = "";
        public string Edition = "2024";
        public string Cr = "";
        public string MType = "";
        public int Hp;
        public int Ac;
        public int Xp;
        public double CrVal;
    }

    private static List<Candidate> BuildPool(string landscape)
    {
        var result = new List<Candidate>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var allowed = landscape != "По местности" && LandscapeTypes.TryGetValue(landscape, out var t) ? t : null;

        foreach (var ed in new[] { "2024", "2014" })
        {
            foreach (var e in BestiaryData.Entries(ed))
            {
                if (string.IsNullOrWhiteSpace(e.N) || !seen.Add(e.N)) continue;
                var mt0 = (e.Mt ?? "").Trim();
                if (mt0.Contains("Ловушк", StringComparison.OrdinalIgnoreCase)
                    || mt0.Contains("Транспорт", StringComparison.OrdinalIgnoreCase)
                    || e.N.Contains("Капкан", StringComparison.OrdinalIgnoreCase)
                    || e.N.Contains("Ловушка", StringComparison.OrdinalIgnoreCase)
                    || e.N.Contains("Западня", StringComparison.OrdinalIgnoreCase))
                    continue;
                var cr = BestiaryData.CrValue(e.Cr);
                if (cr < 0) continue;
                var mt = (e.Mt ?? "").Trim();
                if (allowed != null && allowed.Length > 0 && !allowed.Any(a => mt.Contains(a, StringComparison.OrdinalIgnoreCase)))
                    continue;
                var st = BestiaryData.Find(e.N, ed);
                if (st == null) continue;
                int xp = BestiaryData.XpForCr(cr);
                if (xp <= 0) continue;
                result.Add(new Candidate
                {
                    Name = e.N, Edition = ed, Cr = (e.Cr ?? "").Trim(), MType = mt,
                    Hp = st.Hp, Ac = st.Ac, Xp = xp, CrVal = cr,
                });
            }
        }
        return result;
    }

    private static Candidate? PickInRange(List<Candidate> pool, double minXp, double maxXp, Random r, HashSet<string> used)
    {
        var list = pool.Where(c => c.Xp >= minXp && c.Xp <= maxXp && !used.Contains(c.Name)).ToList();
        if (list.Count == 0) list = pool.Where(c => !used.Contains(c.Name)).ToList();
        if (list.Count == 0) return null;
        return list[r.Next(list.Count)];
    }

    private static EncGroup MakeGroup(Candidate c, int count, List<string> usedNames)
    {
        usedNames.Add(c.Name);
        return new EncGroup
        {
            Name = c.Name, Count = Math.Max(1, count), Hp = c.Hp, Ac = c.Ac,
            Cr = c.Cr, Edition = c.Edition, MType = c.MType, Color = ColorFor(c.MType),
        };
    }

    public static GenResult Encounter(EncounterConfig cfg)
    {
        var r = new Random();
        var (partyCount, avgLevel) = Party();
        int diff = DifficultyIndex(cfg.Difficulty);
        int budget = Math.Max(100, ThresholdFor(avgLevel, diff) * Math.Max(1, partyCount));

        var landscape = cfg.Landscape;
        if (landscape == "По местности")
        {
            // по типу противников: подбираем по «ощущению» — просто случайный ландшафт
            landscape = Pick("Лес", "Поле", "Подземелье", "Дом", "Подвал", "Пещера");
        }

        var pool = BuildPool(landscape);
        if (pool.Count == 0) pool = BuildPool("По местности");

        var usedNames = new List<string>();
        var groups = new List<EncGroup>();
        var usedSet = new HashSet<string>();

        switch (cfg.Composition)
        {
            case "Один сильный":
            {
                var strong = PickInRange(pool, budget * 0.45, budget * 0.95, r, usedSet);
                if (strong != null) groups.Add(MakeGroup(strong, 1, usedNames));
                if (groups.Count == 0 || groups.Sum(g => g.Hp * g.Count) == 0)
                {
                    var any = PickInRange(pool, 0, budget, r, usedSet);
                    if (any != null) groups.Add(MakeGroup(any, 1, usedNames));
                }
                break;
            }
            case "Много мелких":
            {
                int picks = 2;
                for (int i = 0; i < picks; i++)
                {
                    var small = PickInRange(pool, 10, Math.Max(50, budget * 0.12), r, usedSet);
                    if (small == null) break;
                    int count = Math.Clamp(budget / Math.Max(1, small.Xp * picks), 3, 10);
                    groups.Add(MakeGroup(small, count, usedNames));
                }
                break;
            }
            case "Смешанно":
            {
                var strong = PickInRange(pool, budget * 0.30, budget * 0.55, r, usedSet);
                if (strong != null) groups.Add(MakeGroup(strong, 1, usedNames));
                var small = PickInRange(pool, 10, Math.Max(50, budget * 0.08), r, usedSet);
                if (small != null) groups.Add(MakeGroup(small, Math.Clamp(budget / Math.Max(1, small.Xp * 4), 3, 8), usedNames));
                break;
            }
            default: // "Несколько средних"
            {
                int picks = 3 + r.Next(0, 2);
                for (int i = 0; i < picks; i++)
                {
                    var mid = PickInRange(pool, budget * 0.12, budget * 0.40, r, usedSet);
                    if (mid == null) break;
                    int count = Math.Clamp((int)Math.Round(budget * 0.75 / Math.Max(1, mid.Xp * picks)), 1, 4);
                    groups.Add(MakeGroup(mid, count, usedNames));
                }
                break;
            }
        }

        if (groups.Count == 0)
        {
            var fallback = PickInRange(pool, 10, budget * 2, r, usedSet);
            if (fallback != null) groups.Add(MakeGroup(fallback, 2, usedNames));
        }

        var spec = new EncounterSpec
        {
            Terrain = landscape,
            Difficulty = cfg.Difficulty,
            Composition = cfg.Composition,
            Placement = cfg.Placement,
            Landscape = landscape,
            CreateMap = cfg.CreateMap,
            Weather = Pick(EncWeather),
            Activity = Pick(Activities),
            Twist = Pick(GenericTwists),
            Loot = LootLine(),
            Groups = groups,
        };

        var res = new GenResult
        {
            Title = "Стычка · " + cfg.Difficulty,
            Main = landscape + " · " + cfg.Composition,
            Caption = $"{cfg.Placement} · погода: {spec.Weather} · партия: {partyCount} чел., ср. {avgLevel} ур. · бюджет {budget} опыта",
            Encounter = spec,
        };

        int total = groups.Sum(g => g.Count);
        res.Rows.Add(new GenRow("Сложность", cfg.Difficulty + " · " + cfg.Composition));
        res.Rows.Add(new GenRow("Расположение", cfg.Placement));
        res.Rows.Add(new GenRow("Погода", spec.Weather));
        res.Rows.Add(new GenRow("Занятие", spec.Activity));
        res.Rows.Add(new GenRow("Твист", spec.Twist));
        res.Rows.Add(new GenRow("Добыча", spec.Loot));
        foreach (var g in groups)
        {
            var stats = BestiaryData.Find(g.Name, g.Edition);
            string line = $"×{g.Count} · ОП {g.Cr}"
                          + (stats != null ? $" · КД {g.Ac}, ХП {g.Hp}" : "")
                          + (string.IsNullOrWhiteSpace(g.MType) ? "" : $" · {g.MType}");
            res.Rows.Add(new GenRow(g.Name, line));
        }
        res.Rows.Add(new GenRow("Всего", total + " противников"));
        if (cfg.CreateMap) res.Rows.Add(new GenRow("Карта", "будет создана новая локация с фоном «" + landscape + "»"));
        return res;
    }
}
