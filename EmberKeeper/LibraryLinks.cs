using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;

namespace EmberKeeper;

/// <summary>Цель перехода по упоминанию в тексте статьи.</summary>
public sealed class LibLinkTarget
{
    public string Cat { get; init; } = "";
    public string Name { get; init; } = "";
    public string Edition { get; init; } = "";
}

/// <summary>
/// Индекс упоминаний: названия заклинаний, предметов, монстров, состояний и т.п.
/// Используется для превращения упоминаний в кликабельные ссылки.
/// </summary>
public static class LibraryLinks
{
    private static readonly string[] CatOrder =
    {
        "spells", "items", "bestiary", "feats", "races", "backgrounds", "classes",
    };

    private static readonly (string Form, string Canon)[] ConditionAliases =
    {
        ("Испуганный", "Испуган"), ("Отравленный", "Отравлен"),
        ("Парализованный", "Парализован"), ("Очарованный", "Очарован"),
        ("Ослеплённый", "Ослеплён"), ("Оглохший", "Оглохший"),
        ("Невидимый", "Невидимый"), ("Схваченный", "Схвачен"),
        ("Опутанный", "Опутан"), ("Оглушённый", "Оглушён"),
    };

    private static Dictionary<string, LibLinkTarget>? _index;
    private static Regex? _regex;
    private static string _builtFor = "";

    public static void Ensure(string edition)
    {
        if (_index != null && _builtFor == edition) return;
        Build(edition);
    }

    private static void Build(string edition)
    {
        var index = new Dictionary<string, LibLinkTarget>(StringComparer.OrdinalIgnoreCase);

        // состояния — встроенный справочник
        try
        {
            var conditions = GlossaryPage.AllConditions.Select(c => c.Term).ToHashSet();
            foreach (var (term, _) in GlossaryPage.AllConditions)
            {
                if (term.Length >= 4)
                    index.TryAdd(term, new LibLinkTarget { Cat = "codex", Name = term, Edition = "" });
            }
            foreach (var (form, canon) in ConditionAliases)
            {
                if (conditions.Contains(canon))
                    index[form] = new LibLinkTarget { Cat = "codex", Name = canon, Edition = "" };
            }
        }
        catch { }

        foreach (var ed in new[] { edition, edition == "2024" ? "2014" : "2024" })
        {
            foreach (var cat in CatOrder)
            {
                try
                {
                    foreach (var e in DataStore.Load(ed, cat))
                    {
                        if (string.IsNullOrWhiteSpace(e.N) || e.N.Length < 4) continue;
                        index.TryAdd(e.N, new LibLinkTarget { Cat = cat, Name = e.N, Edition = ed });
                    }
                }
                catch { }
            }
        }

        _index = index;
        _builtFor = edition;

        // один большой regex: сначала длинные названия, чтобы «Огненный шар» не съедался «Огнём»
        var names = index.Keys.Where(n => n.Length >= 4)
                              .OrderByDescending(n => n.Length)
                              .Select(Regex.Escape);
        var pattern = @"(?<![\p{L}\p{N}])(" + string.Join("|", names) + @")(?![\p{L}\p{N}])";
        try
        {
            _regex = new Regex(pattern, RegexOptions.IgnoreCase | RegexOptions.CultureInvariant,
                TimeSpan.FromSeconds(2));
        }
        catch { _regex = null; }
    }

    public sealed record Piece(bool IsLink, string Text, LibLinkTarget? Target);

    /// <summary>Разбить текст на обычные куски и упоминания-ссылки.</summary>
    // Слова, которые часто являются обычными терминами, а не названиями статей
    private static readonly HashSet<string> RiskyWords = new(StringComparer.OrdinalIgnoreCase)
    {
        "Сопротивление", "Уязвимость", "Иммунитет", "Свет", "Тьма", "Огонь", "Щит", "Сон",
        "Полёт", "Ускорение", "Невидимость", "Защита", "Лечение", "Страх", "Молчание",
        "Паутина", "Вода", "Туман", "Иллюзия", "Внушение", "Приказ", "Оберег", "Доспех",
        "Оружие", "Урон", "Порча", "Метка", "Дружба", "Понимание", "Внушение", "Круг", "Мороз",
    };

    private static readonly string[] CueWords =
    {
        "заклинани", "заговор", "предмет", "состояни", "черт", "умени", "эффект", "магическ",
    };

    private static bool ShouldLink(string text, int index, int length, string value, LibLinkTarget target, string? skipName)
    {
        if (!string.IsNullOrEmpty(skipName) && string.Equals(value, skipName, StringComparison.OrdinalIgnoreCase))
            return false;
        if (index < 0 || index + length > text.Length) return false;

        // состояния — ссылаемся в любом регистре (термины правил)
        if (target.Cat == "codex") return true;

        // названия статей в тексте пишутся с заглавной буквы
        if (!char.IsUpper(value[0])) return false;

        bool multiword = value.Contains(' ');
        if (multiword) return true;

        if (!RiskyWords.Contains(value)) return true;

        // рискованное одиночное слово: ссылаемся только при явном указании на статью
        if (index > 0 && "\"\u00ab".IndexOf(text[index - 1]) >= 0) return true;
        var before = text[Math.Max(0, index - 26)..index].ToLowerInvariant();
        foreach (var cue in CueWords)
        {
            int ci = before.LastIndexOf(cue, StringComparison.Ordinal);
            if (ci >= 0 && before.Length - (ci + cue.Length) <= 14) return true;
        }
        return false;
    }

    public static List<Piece> Tokenize(string? text, string edition, string? skipName = null)
    {
        var result = new List<Piece>();
        if (string.IsNullOrEmpty(text)) return result;
        Ensure(edition);
        if (_regex == null || _index == null)
        {
            result.Add(new Piece(false, text, null));
            return result;
        }

        try
        {
            int last = 0;
            foreach (Match m in _regex.Matches(text))
            {
                if (!_index.TryGetValue(m.Value, out var target)) continue;
                if (!ShouldLink(text, m.Index, m.Length, m.Value, target, skipName)) continue;
                if (m.Index > last) result.Add(new Piece(false, text[last..m.Index], null));
                result.Add(new Piece(true, m.Value, target));
                last = m.Index + m.Length;
            }
            if (last < text.Length) result.Add(new Piece(false, text[last..], null));
        }
        catch
        {
            result.Clear();
            result.Add(new Piece(false, text, null));
        }
        return result;
    }
}
