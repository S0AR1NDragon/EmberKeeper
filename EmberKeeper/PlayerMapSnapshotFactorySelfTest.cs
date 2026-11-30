using System;
using EmberKeeper.Networking;

namespace EmberKeeper;

/// <summary>Regression checks ensuring map snapshots never disclose hidden map elements.</summary>
public static class PlayerMapSnapshotFactorySelfTest
{
    public static void Run()
    {
        var map = new MapDoc
        {
            Name = "Проверка видимости",
            Cols = 3,
            Rows = 3,
            FogOn = true,
            VisionMode = true
        };
        map.EnsureVision();
        map.SetFog(2, 2, false);

        map.Tokens.Add(new Token
        {
            Id = "visible-token",
            Name = "Видимый страж",
            X = 0,
            Y = 0,
            Type = "mob"
        });
        map.Tokens.Add(new Token
        {
            Id = "hidden-flag",
            Name = "Скрытый токен",
            X = 0,
            Y = 0,
            Hidden = true
        });
        map.Tokens.Add(new Token
        {
            Id = "under-fog",
            Name = "Токен в тумане",
            X = 2,
            Y = 2
        });

        map.Props.Add(new Prop { Name = "Открытый сундук", X = 0, Y = 0 });
        map.Props.Add(new Prop { Name = "Секретная дверь", X = 2, Y = 2 });
        map.Props.Add(new Prop { Name = "Всегда видимый знак", X = 2, Y = 2, AlwaysVisible = true });
        map.Props.Add(new Prop { Name = "Скрытый тайник", X = 0, Y = 0, Hidden = true });

        map.Templates.Add(new Template { Kind = "circle", X = 0, Y = 0, SizeFt = 20 });
        map.Templates.Add(new Template { Kind = "cone", X = 2, Y = 2, SizeFt = 30 });
        map.Templates.Add(new Template { Kind = "square", X = 0, Y = 0, Hidden = true });

        var snapshot = PlayerMapSnapshotFactory.Create(map)
            ?? throw new InvalidOperationException("Не удалось создать снимок карты.");

        if (snapshot.Tokens.Count != 1 || snapshot.Tokens[0].Name != "Видимый страж")
            throw new InvalidOperationException("Снимок карты содержит скрытый токен или токен из тумана.");
        if (snapshot.Props.Count != 2)
            throw new InvalidOperationException("Снимок карты содержит скрытый предмет или предмет вне видимости.");
        if (snapshot.Templates.Count != 1 || snapshot.Templates[0].Kind != "circle")
            throw new InvalidOperationException("Снимок карты содержит скрытый шаблон или шаблон вне видимости.");
        if (snapshot.VisibleCells.Count != 9 || snapshot.VisibleCells[8])
            throw new InvalidOperationException("Маска тумана не соответствует исходной карте.");
        if (snapshot.ExploredCells.Count != 9 || !snapshot.ExploredCells[0] || snapshot.ExploredCells[8])
            throw new InvalidOperationException("Маска разведанных клеток сформирована неверно.");
    }
}
