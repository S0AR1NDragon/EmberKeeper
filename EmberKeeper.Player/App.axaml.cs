using Avalonia;
using Avalonia.Controls;
using Avalonia.Controls.ApplicationLifetimes;
using Avalonia.Markup.Xaml;

namespace EmberKeeper.Player;

public partial class App : Application
{
    public override void Initialize() => AvaloniaXamlLoader.Load(this);

    public override void OnFrameworkInitializationCompleted()
    {
        if (ApplicationLifetime is IClassicDesktopStyleApplicationLifetime desktop)
        {
            desktop.MainWindow = new Window
            {
                Title = "EmberKeeper Player",
                Width = 980,
                Height = 760,
                MinWidth = 360,
                MinHeight = 560,
                WindowStartupLocation = WindowStartupLocation.CenterScreen,
                Content = new PlayerMainView()
            };
        }
        else if (ApplicationLifetime is IActivityApplicationLifetime android)
        {
            android.MainViewFactory = () => new PlayerMainView();
        }

        base.OnFrameworkInitializationCompleted();
    }
}
