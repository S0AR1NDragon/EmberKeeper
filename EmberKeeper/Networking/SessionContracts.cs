using System;
using System.Collections.Generic;
using System.Linq;

namespace EmberKeeper.Networking;

/// <summary>
/// Единный режим редактирования листов для всей игровой сессии.
/// Режим задаётся мастером и одинаков для всех подключённых игроков.
/// </summary>
public enum CharacterEditMode
{
    FullAccess = 0,
    LimitedAccess = 1,
    ViewOnly = 2
}

/// <summary>Поля листа, для которых сервер может отдельно проверить право записи.</summary>
public enum CharacterField
{
    Name,
    Appearance,
    Personality,
    Backstory,
    AbilityScores,
    SavingThrows,
    Skills,
    ArmorClass,
    HitPoints,
    HitDice,
    Level,
    Experience,
    Speed,
    Initiative,
    Darkvision,
    PassivePerception,
    Spellcasting,
    Proficiencies,
    Inventory,
    Currency,
    Attacks,
    Features,
    Feats,
    Spells,
    Conditions,
    Notes
}

/// <summary>Роль участника в LAN-сессии.</summary>
public enum SessionRole
{
    GameMaster = 0,
    Player = 1
}

/// <summary>Видимость данных на стороне игрока. Скрытые данные не должны попадать в DTO.</summary>
public enum PlayerDataVisibility
{
    Hidden = 0,
    OwnerOnly = 1,
    Everyone = 2
}

/// <summary>
/// Серверная политика доступа. UI может использовать её для отображения состояния,
/// но сетевой обработчик обязан повторно проверять каждую операцию через эти методы.
/// </summary>
public static class SessionAccessPolicy
{
    private static readonly HashSet<CharacterField> LimitedPlayerFields = new()
    {
        CharacterField.Name,
        CharacterField.Appearance,
        CharacterField.Personality,
        CharacterField.Backstory,
        CharacterField.Inventory,
        CharacterField.Currency,
        CharacterField.Notes
    };

    public static bool CanEditCharacter(
        SessionRole role,
        CharacterEditMode mode,
        CharacterField field)
    {
        if (role == SessionRole.GameMaster)
            return true;

        return mode switch
        {
            CharacterEditMode.FullAccess => true,
            CharacterEditMode.LimitedAccess => LimitedPlayerFields.Contains(field),
            CharacterEditMode.ViewOnly => false,
            _ => false
        };
    }

    public static bool CanView(
        SessionRole viewerRole,
        string? viewerPlayerId,
        string? ownerPlayerId,
        PlayerDataVisibility visibility)
    {
        if (viewerRole == SessionRole.GameMaster)
            return true;

        return visibility switch
        {
            PlayerDataVisibility.Hidden => false,
            PlayerDataVisibility.OwnerOnly =>
                !string.IsNullOrWhiteSpace(viewerPlayerId) &&
                string.Equals(viewerPlayerId, ownerPlayerId, StringComparison.Ordinal),
            PlayerDataVisibility.Everyone => true,
            _ => false
        };
    }

    public static bool CanReadPrivateChat(SessionRole role, string? viewerPlayerId,
        string? participantA, string? participantB)
    {
        // Прозрачная модель сессии: мастер имеет доступ ко всем перепискам.
        if (role == SessionRole.GameMaster)
            return true;

        if (string.IsNullOrWhiteSpace(viewerPlayerId))
            return false;

        return string.Equals(viewerPlayerId, participantA, StringComparison.Ordinal) ||
               string.Equals(viewerPlayerId, participantB, StringComparison.Ordinal);
    }
}

/// <summary>
/// Безопасная проекция игрока. В сетевой ответ следует включать только поля,
/// которые мастер разрешил показать; не сериализуйте внутренние модели кампании напрямую.
/// </summary>
public sealed record PlayerVisibleCharacter
{
    public required string Id { get; init; }
    public required string Name { get; init; }
    public string Race { get; init; } = "";
    public string Class { get; init; } = "";
    public string Subclass { get; init; } = "";
    public string Background { get; init; } = "";
    public string Level { get; init; } = "1";
    public int ArmorClass { get; init; }
    public int? CurrentHitPoints { get; init; }
    public int? MaximumHitPoints { get; init; }
    public int TemporaryHitPoints { get; init; }
    public int Initiative { get; init; }
    public int Speed { get; init; }
    public int Darkvision { get; init; }
    public int PassivePerception { get; init; }
    public int Strength { get; init; } = 10;
    public int Dexterity { get; init; } = 10;
    public int Constitution { get; init; } = 10;
    public int Intelligence { get; init; } = 10;
    public int Wisdom { get; init; } = 10;
    public int Charisma { get; init; } = 10;
    public string SavingThrows { get; init; } = "";
    public string Skills { get; init; } = "";
    public string HitDice { get; init; } = "";
    public int HitDiceCurrent { get; init; }
    public int HitDiceMaximum { get; init; }
    public int SpellDifficultyClass { get; init; }
    public int SpellAttackBonus { get; init; }
    public IReadOnlyList<int> SpellSlots { get; init; } = Array.Empty<int>();
    public string Attacks { get; init; } = "";
    public string Spells { get; init; } = "";
    public string Equipment { get; init; } = "";
    public string Currency { get; init; } = "";
    public string Features { get; init; } = "";
    public string Feats { get; init; } = "";
    public string Allies { get; init; } = "";
    public string Goals { get; init; } = "";
    public string Notes { get; init; } = "";
    public string Traits { get; init; } = "";
    public IReadOnlyList<string> PublicConditions { get; init; } = Array.Empty<string>();
}

/// <summary>Один токен карты, который мастер разрешил показать игрокам.</summary>
public sealed record PlayerVisibleMapToken
{
    public required string Id { get; init; }
    public required string Name { get; init; }
    public double X { get; init; }
    public double Y { get; init; }
    public double Cells { get; init; } = 1;
    public string Color { get; init; } = "#d99b4a";
    public string Type { get; init; } = "mob";
}

/// <summary>Публичный предмет карты. Скрытые предметы и их названия в снимок не попадают.</summary>
public sealed record PlayerVisibleMapProp
{
    public required string Name { get; init; }
    public string Icon { get; init; } = "box";
    public double X { get; init; }
    public double Y { get; init; }
    public double Cells { get; init; } = 1;
}

/// <summary>Публичный шаблон области на карте.</summary>
public sealed record PlayerVisibleMapTemplate
{
    public string Kind { get; init; } = "circle";
    public double X { get; init; }
    public double Y { get; init; }
    public double SizeFeet { get; init; }
    public double Angle { get; init; }
}

/// <summary>
/// Безопасная проекция карты. В ней нет локального пути фона, стен мастера,
/// ссылок на внутренние модели, скрытых токенов/предметов/шаблонов или их заметок.
/// Маски ячеек передаются в порядке строк: индекс = row * Columns + column.
/// </summary>
public sealed record PlayerMapSnapshot
{
    public required string Name { get; init; }
    /// <summary>SHA-256 of the player-safe, resized background image.</summary>
    public string? BackgroundImageId { get; init; }
    /// <summary>Base64 image bytes, sent only when the player does not have this image yet.</summary>
    public string? BackgroundImageBase64 { get; init; }
    public double BackgroundScale { get; init; }
    public double GridOffsetX { get; init; }
    public double GridOffsetY { get; init; }
    public int Columns { get; init; }
    public int Rows { get; init; }
    public int GridSize { get; init; }
    public int FeetPerCell { get; init; }
    public string GridShape { get; init; } = "square";
    public bool GridVisible { get; init; }
    public bool FogEnabled { get; init; }
    public IReadOnlyList<bool> VisibleCells { get; init; } = Array.Empty<bool>();
    public IReadOnlyList<bool> ExploredCells { get; init; } = Array.Empty<bool>();
    public IReadOnlyList<PlayerVisibleMapToken> Tokens { get; init; } = Array.Empty<PlayerVisibleMapToken>();
    public IReadOnlyList<PlayerVisibleMapProp> Props { get; init; } = Array.Empty<PlayerVisibleMapProp>();
    public IReadOnlyList<PlayerVisibleMapTemplate> Templates { get; init; } = Array.Empty<PlayerVisibleMapTemplate>();
}

/// <summary>Минимальный снимок сессии для клиента игрока — без секретов мастера и чужих листов.</summary>
public sealed record PlayerSessionSnapshot
{
    public required string SessionId { get; init; }
    public required string DisplayName { get; init; }
    public required IReadOnlyList<string> ConnectedPlayers { get; init; }
    public IReadOnlyList<PlayerVisibleCharacter> VisibleCharacters { get; init; } =
        Array.Empty<PlayerVisibleCharacter>();
    public PlayerMapSnapshot? Map { get; init; }
    public string? CurrentPresentation { get; init; }
    /// <summary>Текст, опубликованный мастером на экран игроков.</summary>
    public string? CurrentText { get; init; }
    public string? CurrentSceneImage { get; init; }
    public string? CurrentMapImage { get; init; }
}

/// <summary>Команда изменения листа. Перед применением сервер проверяет роль, режим и поле.</summary>
public sealed record CharacterFieldUpdate
{
    public required string CharacterId { get; init; }
    public required CharacterField Field { get; init; }
    public required string ValueJson { get; init; }
}

/// <summary>Метаданные личного сообщения. Сервер не должен отдавать переписку постороннему игроку.</summary>
public sealed record PrivateChatMessage
{
    public required string MessageId { get; init; }
    public required string SenderPlayerId { get; init; }
    public required string RecipientPlayerId { get; init; }
    public required string Text { get; init; }
    public DateTimeOffset SentAt { get; init; } = DateTimeOffset.UtcNow;
}
