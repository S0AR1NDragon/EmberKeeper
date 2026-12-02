#if ANDROID
using Android.App;
using Android.Content.PM;
using Avalonia.Android;

namespace EmberKeeper.Player;

[Activity(
    Label = "EmberKeeper Player",
    Theme = "@android:style/Theme.Material.Light.NoActionBar",
    MainLauncher = true,
    Exported = true,
    ConfigurationChanges = ConfigChanges.Orientation
        | ConfigChanges.ScreenSize
        | ConfigChanges.UiMode
        | ConfigChanges.ScreenLayout
        | ConfigChanges.SmallestScreenSize)]
public class MainActivity : AvaloniaMainActivity<App>
{
}
#endif
