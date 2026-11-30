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
    Proficiencies,
    Inventory,
    Currency,
    Features,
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
    public int? CurrentHitPoints { get; init; }
    public int? MaximumHitPoints { get; init; }
    public IReadOnlyList<string> PublicConditions { get; init; } = Array.Empty<string>();
}

/// <summary>Минимальный снимок сессии для клиента игрока — без секретов мастера и чужих листов.</summary>
public sealed record PlayerSessionSnapshot
{
    public required string SessionId { get; init; }
    public required string DisplayName { get; init; }
    public required IReadOnlyList<string> ConnectedPlayers { get; init; }
    public IReadOnlyList<PlayerVisibleCharacter> VisibleCharacters { get; init; } =
        Array.Empty<PlayerVisibleCharacter>();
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
