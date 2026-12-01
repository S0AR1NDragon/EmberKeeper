using System;
using System.Threading.Tasks;

namespace EmberKeeper.Networking;

/// <summary>Loopback regression test for connection, chat routing and server-side edit permissions.</summary>
public static class LanSessionSelfTest
{
    public static async Task RunAsync()
    {
        await using var host = new LanSessionHost("Тестовая кампания");
        await host.StartAsync(0);

        if (host.Port <= 0)
            throw new InvalidOperationException("Хост не получил свободный TCP-порт.");

        var hostChat = NewSource<SessionChatReceived>();
        host.ChatReceived += item => hostChat.TrySetResult(item);

        await using var alice = new LanSessionClient();
        await using var bob = new LanSessionClient();

        var aliceWelcome = await alice.ConnectAsync(
            "127.0.0.1", host.Port, host.PairingCode, "Алиса").WaitAsync(TimeSpan.FromSeconds(5));
        var bobWelcome = await bob.ConnectAsync(
            "127.0.0.1", host.Port, host.PairingCode, "Боб").WaitAsync(TimeSpan.FromSeconds(5));

        if (string.IsNullOrWhiteSpace(aliceWelcome.PrivacyNotice) ||
            !aliceWelcome.PrivacyNotice.Contains("мастер", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("Клиенту не показано уведомление о видимости личных сообщений.");

        if (host.ConnectedPlayers.Count != 2)
            throw new InvalidOperationException("Список подключённых игроков не совпадает с числом клиентов.");

        host.AssignCharacterToPlayer(alice.PlayerId!, "hero-1");
        host.AssignCharacterToPlayer(bob.PlayerId!, "hero-2");
        if (host.GetAssignedPlayerId("hero-1") != alice.PlayerId)
            throw new InvalidOperationException("Сервер не сохранил владельца листа.");

        bool duplicateAssignmentRejected = false;
        try { host.AssignCharacterToPlayer(bob.PlayerId!, "hero-1"); }
        catch (InvalidOperationException) { duplicateAssignmentRejected = true; }
        if (!duplicateAssignmentRejected)
            throw new InvalidOperationException("Сервер разрешил назначить один лист двум игрокам.");

        var aliceCharacter = NewSource<LanWireMessage>();
        var bobSawAliceCharacter = false;
        alice.MessageReceived += message =>
        {
            if (message.Type == "character.snapshot" && message.Character?.Id == "hero-1")
                aliceCharacter.TrySetResult(message);
        };
        bob.MessageReceived += message =>
        {
            if (message.Type == "character.snapshot" && message.Character?.Id == "hero-1")
                bobSawAliceCharacter = true;
        };
        await host.PublishCharacterSnapshotAsync(alice.PlayerId!, new PlayerVisibleCharacter
        {
            Id = "hero-1",
            Name = "Лист Алисы",
            CurrentHitPoints = 22,
            MaximumHitPoints = 30
        });
        var receivedCharacter = await aliceCharacter.Task.WaitAsync(TimeSpan.FromSeconds(5));
        await Task.Delay(150);
        if (receivedCharacter.Character?.Name != "Лист Алисы" || bobSawAliceCharacter)
            throw new InvalidOperationException("Лист персонажа не был изолирован для назначенного игрока.");

        // Проверяем политики видимости до реального обмена данными.
        if (SessionAccessPolicy.CanView(SessionRole.Player, alice.PlayerId, null, PlayerDataVisibility.Hidden))
            throw new InvalidOperationException("Скрытые данные доступны игроку.");
        if (!SessionAccessPolicy.CanView(SessionRole.Player, alice.PlayerId, alice.PlayerId, PlayerDataVisibility.OwnerOnly))
            throw new InvalidOperationException("Владелец не видит собственные данные.");
        if (SessionAccessPolicy.CanView(SessionRole.Player, alice.PlayerId, bob.PlayerId, PlayerDataVisibility.OwnerOnly))
            throw new InvalidOperationException("Игрок видит закрытые данные другого игрока.");
        if (!SessionAccessPolicy.CanReadPrivateChat(SessionRole.GameMaster, null, alice.PlayerId, bob.PlayerId))
            throw new InvalidOperationException("Мастер не имеет доступа к личной переписке.");
        if (SessionAccessPolicy.CanReadPrivateChat(SessionRole.Player, "outsider", alice.PlayerId, bob.PlayerId))
            throw new InvalidOperationException("Посторонний игрок видит личную переписку.");
        if (!SessionAccessPolicy.CanEditCharacter(SessionRole.GameMaster, CharacterEditMode.ViewOnly, CharacterField.AbilityScores))
            throw new InvalidOperationException("Мастер потерял полный доступ в режиме только просмотра.");

        var aliceSnapshot = NewSource<LanWireMessage>();
        var bobSnapshot = NewSource<LanWireMessage>();
        alice.MessageReceived += message =>
        {
            if (message.Type == "session.snapshot" && message.Snapshot?.CurrentText == "тестовая заметка на экране")
                aliceSnapshot.TrySetResult(message);
        };
        bob.MessageReceived += message =>
        {
            if (message.Type == "session.snapshot" && message.Snapshot?.CurrentText == "тестовая заметка на экране")
                bobSnapshot.TrySetResult(message);
        };

        var testMapBytes = Convert.ToBase64String(new byte[128 * 1024]);
        var testMap = new PlayerMapSnapshot
        {
            Name = "Тестовая карта",
            BackgroundImageId = "test-image-sha",
            BackgroundImageBase64 = testMapBytes,
            Columns = 1,
            Rows = 1,
            GridSize = 64,
            VisibleCells = new[] { true },
            ExploredCells = new[] { true }
        };
        host.PublishSnapshot(new PlayerSessionSnapshot
        {
            SessionId = host.SessionId,
            DisplayName = "Тестовая кампания",
            ConnectedPlayers = Array.Empty<string>(),
            CurrentPresentation = "Сообщение мастера",
            CurrentText = "тестовая заметка на экране",
            Map = testMap
        });

        await Task.WhenAll(
            aliceSnapshot.Task.WaitAsync(TimeSpan.FromSeconds(5)),
            bobSnapshot.Task.WaitAsync(TimeSpan.FromSeconds(5)));

        if (aliceSnapshot.Task.Result.Snapshot?.Map?.BackgroundImageBase64?.Length != testMapBytes.Length ||
            bobSnapshot.Task.Result.Snapshot?.Map?.BackgroundImageBase64?.Length != testMapBytes.Length)
            throw new InvalidOperationException("Фоновое изображение карты не дошло до обоих клиентов.");

        // Дожидаемся, пока сервер зафиксирует факт успешной отправки фонового ресурса.
        await Task.Delay(100);

        var aliceLightSnapshot = NewSource<LanWireMessage>();
        var bobLightSnapshot = NewSource<LanWireMessage>();
        alice.MessageReceived += message =>
        {
            if (message.Type == "session.snapshot" && message.Snapshot?.CurrentText == "следующее обновление")
                aliceLightSnapshot.TrySetResult(message);
        };
        bob.MessageReceived += message =>
        {
            if (message.Type == "session.snapshot" && message.Snapshot?.CurrentText == "следующее обновление")
                bobLightSnapshot.TrySetResult(message);
        };
        host.PublishSnapshot(new PlayerSessionSnapshot
        {
            SessionId = host.SessionId,
            DisplayName = "Тестовая кампания",
            ConnectedPlayers = Array.Empty<string>(),
            CurrentPresentation = "Сообщение мастера",
            CurrentText = "следующее обновление",
            Map = testMap
        });
        await Task.WhenAll(
            aliceLightSnapshot.Task.WaitAsync(TimeSpan.FromSeconds(5)),
            bobLightSnapshot.Task.WaitAsync(TimeSpan.FromSeconds(5)));
        if (aliceLightSnapshot.Task.Result.Snapshot?.Map?.BackgroundImageBase64 != null ||
            bobLightSnapshot.Task.Result.Snapshot?.Map?.BackgroundImageBase64 != null)
            throw new InvalidOperationException("Повторное обновление переслало уже полученное фоновое изображение.");

        var aliceGeneral = NewSource<LanWireMessage>();
        var bobGeneral = NewSource<LanWireMessage>();
        alice.MessageReceived += message =>
        {
            if (message.Type == "chat.message" && message.Channel == "general" && message.Text == "общий тест")
                aliceGeneral.TrySetResult(message);
        };
        bob.MessageReceived += message =>
        {
            if (message.Type == "chat.message" && message.Channel == "general" && message.Text == "общий тест")
                bobGeneral.TrySetResult(message);
        };

        await alice.SendChatAsync("общий тест");
        var observedGeneral = await hostChat.Task.WaitAsync(TimeSpan.FromSeconds(5));
        await Task.WhenAll(
            aliceGeneral.Task.WaitAsync(TimeSpan.FromSeconds(5)),
            bobGeneral.Task.WaitAsync(TimeSpan.FromSeconds(5)));

        if (observedGeneral.Channel != "general" || observedGeneral.SenderName != "Алиса")
            throw new InvalidOperationException("Общее сообщение некорректно доставлено мастеру.");

        if (aliceSnapshot.Task.Result.Snapshot?.SessionId != host.SessionId ||
            bobSnapshot.Task.Result.Snapshot?.CurrentText != "тестовая заметка на экране")
            throw new InvalidOperationException("Опубликованный текст не дошёл до клиентов игроков.");

        var masterGeneralEvent = NewSource<SessionChatReceived>();
        var aliceMasterGeneral = NewSource<LanWireMessage>();
        var bobMasterGeneral = NewSource<LanWireMessage>();
        host.ChatReceived += item =>
        {
            if (item.SenderId == "gm" && item.Channel == "general" && item.Text == "объявление мастера")
                masterGeneralEvent.TrySetResult(item);
        };
        alice.MessageReceived += message =>
        {
            if (message.Type == "chat.message" && message.Text == "объявление мастера")
                aliceMasterGeneral.TrySetResult(message);
        };
        bob.MessageReceived += message =>
        {
            if (message.Type == "chat.message" && message.Text == "объявление мастера")
                bobMasterGeneral.TrySetResult(message);
        };
        await host.BroadcastToPlayersAsync("объявление мастера");
        var masterGeneral = await masterGeneralEvent.Task.WaitAsync(TimeSpan.FromSeconds(5));
        await Task.WhenAll(
            aliceMasterGeneral.Task.WaitAsync(TimeSpan.FromSeconds(5)),
            bobMasterGeneral.Task.WaitAsync(TimeSpan.FromSeconds(5)));
        if (masterGeneral.SenderName != "Мастер" || masterGeneral.SessionId != host.SessionId)
            throw new InvalidOperationException("Сообщение мастера не попало в событие архива.");

        var masterPrivateEvent = NewSource<SessionChatReceived>();
        var aliceMasterPrivate = NewSource<LanWireMessage>();
        var bobSawMasterPrivate = false;
        host.ChatReceived += item =>
        {
            if (item.SenderId == "gm" && item.Channel == "private" && item.Text == "личный ответ мастера")
                masterPrivateEvent.TrySetResult(item);
        };
        alice.MessageReceived += message =>
        {
            if (message.Type == "chat.message" && message.Channel == "private" && message.Text == "личный ответ мастера")
                aliceMasterPrivate.TrySetResult(message);
        };
        bob.MessageReceived += message =>
        {
            if (message.Type == "chat.message" && message.Text == "личный ответ мастера")
                bobSawMasterPrivate = true;
        };
        await host.SendPrivateMessageToPlayerAsync(alice.PlayerId!, "личный ответ мастера");
        var masterPrivate = await masterPrivateEvent.Task.WaitAsync(TimeSpan.FromSeconds(5));
        await aliceMasterPrivate.Task.WaitAsync(TimeSpan.FromSeconds(5));
        await Task.Delay(100);
        if (masterPrivate.RecipientName != "Алиса" || bobSawMasterPrivate)
            throw new InvalidOperationException("Личное сообщение мастера не сохранило адресата или утекло другому игроку.");

        var privateToBob = NewSource<LanWireMessage>();
        var privateSeenByHost = NewSource<SessionChatReceived>();
        bob.MessageReceived += message =>
        {
            if (message.Type == "chat.message" && message.Channel == "private" && message.Text == "секрет для Боба")
                privateToBob.TrySetResult(message);
        };
        host.ChatReceived += item =>
        {
            if (item.Channel == "private" && item.Text == "секрет для Боба")
                privateSeenByHost.TrySetResult(item);
        };

        await alice.SendChatAsync("секрет для Боба", "private", bob.PlayerId);
        await Task.WhenAll(
            privateToBob.Task.WaitAsync(TimeSpan.FromSeconds(5)),
            privateSeenByHost.Task.WaitAsync(TimeSpan.FromSeconds(5)));

        host.SetCharacterEditMode(CharacterEditMode.LimitedAccess);

        var wrongOwnerRejected = NewSource<LanWireMessage>();
        bob.MessageReceived += message =>
        {
            if (message.Type == "error" &&
                message.Error?.Contains("не назначил", StringComparison.OrdinalIgnoreCase) == true)
                wrongOwnerRejected.TrySetResult(message);
        };
        await bob.SendCharacterUpdateAsync("hero-1", CharacterField.Notes, "\"чужой лист\"");
        await wrongOwnerRejected.Task.WaitAsync(TimeSpan.FromSeconds(5));

        var rejected = NewSource<LanWireMessage>();
        alice.MessageReceived += message =>
        {
            if (message.Type == "error" && message.Error?.Contains("запретил", StringComparison.OrdinalIgnoreCase) == true)
                rejected.TrySetResult(message);
        };
        await alice.SendCharacterUpdateAsync("hero-1", CharacterField.AbilityScores, "{\"str\":18}");
        await rejected.Task.WaitAsync(TimeSpan.FromSeconds(5));

        var acceptedUpdate = NewSource<SessionCharacterUpdateRequested>();
        var refreshedSheet = NewSource<LanWireMessage>();
        alice.MessageReceived += message =>
        {
            if (message.Type == "character.snapshot" &&
                message.Character?.Id == "hero-1" &&
                message.Character.Name == "Лист обновлён мастером")
                refreshedSheet.TrySetResult(message);
        };
        host.CharacterUpdateHandler = async request =>
        {
            acceptedUpdate.TrySetResult(request);
            await host.PublishCharacterSnapshotAsync(request.PlayerId, new PlayerVisibleCharacter
            {
                Id = request.CharacterId,
                Name = "Лист обновлён мастером",
                CurrentHitPoints = 22,
                MaximumHitPoints = 30
            });
            return true;
        };

        var acceptedAck = NewSource<LanWireMessage>();
        alice.MessageReceived += message =>
        {
            if (message.Type == "character.update-accepted" && message.Field == nameof(CharacterField.Notes))
                acceptedAck.TrySetResult(message);
        };
        await alice.SendCharacterUpdateAsync("hero-1", CharacterField.Notes, "\"личная заметка\"");
        await Task.WhenAll(
            acceptedUpdate.Task.WaitAsync(TimeSpan.FromSeconds(5)),
            acceptedAck.Task.WaitAsync(TimeSpan.FromSeconds(5)),
            refreshedSheet.Task.WaitAsync(TimeSpan.FromSeconds(5)));
        if (acceptedUpdate.Task.Result.PlayerId != alice.PlayerId ||
            acceptedUpdate.Task.Result.Field != CharacterField.Notes ||
            refreshedSheet.Task.Result.Character?.Name != "Лист обновлён мастером")
            throw new InvalidOperationException("Обновлённый мастером лист не вернулся назначенному игроку.");

        await Task.Delay(150);
        if (bobSawAliceCharacter)
            throw new InvalidOperationException("Обновление приватного листа утекло другому игроку.");

        host.SetCharacterEditMode(CharacterEditMode.ViewOnly);
        var rejectedInViewOnly = NewSource<LanWireMessage>();
        alice.MessageReceived += message =>
        {
            if (message.Type == "error" && message.Error?.Contains("запретил", StringComparison.OrdinalIgnoreCase) == true)
                rejectedInViewOnly.TrySetResult(message);
        };
        await alice.SendCharacterUpdateAsync("hero-1", CharacterField.Notes, "\"не должно сохраниться\"");
        await rejectedInViewOnly.Task.WaitAsync(TimeSpan.FromSeconds(5));

        var clearedSheet = NewSource<LanWireMessage>();
        alice.MessageReceived += message =>
        {
            if (message.Type == "character.snapshot" && message.Character == null)
                clearedSheet.TrySetResult(message);
        };
        host.ClearCharacterAssignment(alice.PlayerId!);
        await clearedSheet.Task.WaitAsync(TimeSpan.FromSeconds(5));
        var updateAfterUnassign = NewSource<LanWireMessage>();
        alice.MessageReceived += message =>
        {
            if (message.Type == "error" &&
                message.Error?.Contains("не назначил", StringComparison.OrdinalIgnoreCase) == true)
                updateAfterUnassign.TrySetResult(message);
        };
        await alice.SendCharacterUpdateAsync("hero-1", CharacterField.Notes, "\"после снятия назначения\"");
        await updateAfterUnassign.Task.WaitAsync(TimeSpan.FromSeconds(5));
    }

    private static TaskCompletionSource<T> NewSource<T>()
        => new(TaskCreationOptions.RunContinuationsAsynchronously);
}
