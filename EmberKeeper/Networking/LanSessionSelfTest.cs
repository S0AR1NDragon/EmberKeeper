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

        var rejected = NewSource<LanWireMessage>();
        alice.MessageReceived += message =>
        {
            if (message.Type == "error" && message.Error?.Contains("запретил", StringComparison.OrdinalIgnoreCase) == true)
                rejected.TrySetResult(message);
        };
        await alice.SendCharacterUpdateAsync("hero-1", CharacterField.AbilityScores, "{\"str\":18}");
        await rejected.Task.WaitAsync(TimeSpan.FromSeconds(5));

        var acceptedUpdate = NewSource<SessionCharacterUpdateRequested>();
        host.CharacterUpdateHandler = request =>
        {
            acceptedUpdate.TrySetResult(request);
            return Task.FromResult(true);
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
            acceptedAck.Task.WaitAsync(TimeSpan.FromSeconds(5)));

        host.SetCharacterEditMode(CharacterEditMode.ViewOnly);
        var rejectedInViewOnly = NewSource<LanWireMessage>();
        alice.MessageReceived += message =>
        {
            if (message.Type == "error" && message.Error?.Contains("запретил", StringComparison.OrdinalIgnoreCase) == true)
                rejectedInViewOnly.TrySetResult(message);
        };
        await alice.SendCharacterUpdateAsync("hero-1", CharacterField.Notes, "\"не должно сохраниться\"");
        await rejectedInViewOnly.Task.WaitAsync(TimeSpan.FromSeconds(5));
    }

    private static TaskCompletionSource<T> NewSource<T>()
        => new(TaskCreationOptions.RunContinuationsAsynchronously);
}
