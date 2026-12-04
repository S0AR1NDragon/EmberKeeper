# Отдельная программа владельца. Не включать в клиентские сборки.
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding
$OutputEncoding = New-Object System.Text.UTF8Encoding
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$admin = Join-Path $root 'scripts/license-admin.mjs'
if (-not (Test-Path $admin)) {
    [System.Windows.Forms.MessageBox]::Show('Не найден scripts/license-admin.mjs. Запускайте программу из полного исходного проекта.', 'EmberKeeper') | Out-Null
    exit 1
}

$form = New-Object System.Windows.Forms.Form
$form.Text = 'EmberKeeper — генератор лицензий'
$form.ClientSize = New-Object System.Drawing.Size(750, 665)
$form.MinimumSize = New-Object System.Drawing.Size(766, 704)
$form.StartPosition = 'CenterScreen'
$form.Font = New-Object System.Drawing.Font('Segoe UI', 10)
$form.AutoScroll = $true

function LabelAt($text, $x, $y, $w, $h) {
    $c = New-Object System.Windows.Forms.Label
    $c.Text = $text; $c.SetBounds($x, $y, $w, $h); $form.Controls.Add($c); return $c
}
function ButtonAt($text, $x, $y, $w, $h) {
    $c = New-Object System.Windows.Forms.Button
    $c.Text = $text; $c.SetBounds($x, $y, $w, $h); $form.Controls.Add($c); return $c
}
function TextAt($x, $y, $w, $h, $multiline = $false) {
    $c = New-Object System.Windows.Forms.TextBox
    $c.Multiline = $multiline; $c.SetBounds($x, $y, $w, $h); $form.Controls.Add($c); return $c
}
function ErrorBox($message) { [System.Windows.Forms.MessageBox]::Show($form, $message, 'EmberKeeper', 'OK', 'Error') | Out-Null }
function InfoBox($message) { [System.Windows.Forms.MessageBox]::Show($form, $message, 'EmberKeeper', 'OK', 'Information') | Out-Null }
function RunAdmin([string[]]$arguments) {
    # Переменные передаются как отдельные аргументы, а не через shell-команду.
    $result = & node $admin @arguments 2>&1
    $status = $LASTEXITCODE
    $text = ($result | ForEach-Object { $_.ToString() }) -join [Environment]::NewLine
    if ($status -ne 0) { throw $text }
    return $text
}

[void](LabelAt '1. Секретный ключ владельца' 20 15 690 25)
[void](LabelAt 'Храните его вне проекта, сделайте резервную копию и никому не отправляйте.' 20 42 700 25)
$secret = TextAt 20 70 545 28
$browse = ButtonAt 'Выбрать…' 575 68 150 31
$create = ButtonAt 'Создать ключ' 20 110 180 36
[void](LabelAt 'Создание также настроит публичный ключ в исходном проекте. Один раз перед сборкой.' 210 111 515 50)

[void](LabelAt '2. Код устройства клиента' 20 175 690 26)
$device = TextAt 20 204 705 29
[void](LabelAt 'Вставьте код EK1-W-…, EK1-A-… или EK1-B-… с экрана активации.' 20 237 700 28)
$expires = New-Object System.Windows.Forms.CheckBox
$expires.Text = 'Ограничить срок (дата включительно, UTC)'; $expires.SetBounds(20, 275, 385, 30); $form.Controls.Add($expires)
$date = New-Object System.Windows.Forms.DateTimePicker
$date.Format = [System.Windows.Forms.DateTimePickerFormat]::Custom
$date.CustomFormat = 'yyyy-MM-dd'; $date.SetBounds(410, 276, 170, 30); $date.Enabled = $false; $form.Controls.Add($date)
$expires.Add_CheckedChanged({ $date.Enabled = $expires.Checked })
$issue = ButtonAt 'Выдать ключ' 20 315 180 38
[void](LabelAt '3. Ключ активации для клиента' 20 373 690 26)
$token = TextAt 20 403 705 125 $true
$token.ScrollBars = 'Vertical'; $token.ReadOnly = $true
$copy = ButtonAt 'Скопировать ключ' 20 540 200 38
$status = LabelAt 'Готово. Сначала выберите или создайте секретный ключ.' 20 596 700 52

$browse.Add_Click({
    $dialog = New-Object System.Windows.Forms.OpenFileDialog
    $dialog.Title = 'Выберите секретный ключ владельца'; $dialog.Filter = 'Секретный ключ (*.pem)|*.pem|Все файлы (*.*)|*.*'
    if ($dialog.ShowDialog($form) -eq 'OK') { $secret.Text = $dialog.FileName }
    $dialog.Dispose()
})
$create.Add_Click({
    $confirmation = [System.Windows.Forms.MessageBox]::Show($form, 'Создать новую пару ключей? Публичный ключ будет записан в исходный проект. Если ранее ключ уже был настроен, программа не заменит его.', 'Создание ключа', 'OKCancel', 'Warning')
    if ($confirmation -ne 'OK') { return }
    $dialog = New-Object System.Windows.Forms.SaveFileDialog
    $dialog.Title = 'Сохраните секретный ключ ВНЕ папки проекта'; $dialog.Filter = 'Секретный ключ (*.pem)|*.pem'; $dialog.FileName = 'owner-private.pem'; $dialog.OverwritePrompt = $true
    if ($dialog.ShowDialog($form) -ne 'OK') { $dialog.Dispose(); return }
    $file = $dialog.FileName; $dialog.Dispose()
    try {
        $result = RunAdmin @('setup', '--private', $file)
        $secret.Text = $file
        $status.Text = 'Пара создана. Теперь соберите приложение с новым публичным ключом.'
        InfoBox ($result + "`r`n`r`nСоздайте защищённую резервную копию секретного файла. Затем соберите и распространяйте приложение с настроенной конфигурацией.")
    } catch { ErrorBox $_.Exception.Message }
})
$issue.Add_Click({
    $token.Clear()
    if (-not $secret.Text.Trim()) { ErrorBox 'Выберите секретный ключ владельца.'; return }
    if (-not $device.Text.Trim()) { ErrorBox 'Введите код устройства клиента.'; return }
    try {
        $arguments = @('issue', '--private', $secret.Text.Trim(), '--device', $device.Text.Trim())
        if ($expires.Checked) { $arguments += @('--expires', $date.Value.ToString('yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)) }
        $result = RunAdmin $arguments
        $lines = $result -split "`r?`n"
        $value = $lines[-1].Trim()
        if (-not $value.StartsWith('EKL1.')) { throw 'Программа не вернула ключ активации.' }
        $token.Text = $value
        $status.Text = 'Ключ готов. Скопируйте и отправьте его клиенту, не секретный PEM-файл.'
    } catch { ErrorBox $_.Exception.Message }
})
$copy.Add_Click({
    if (-not $token.Text) { ErrorBox 'Сначала выдайте ключ.'; return }
    try { [System.Windows.Forms.Clipboard]::SetText($token.Text); $status.Text = 'Ключ скопирован.' }
    catch { ErrorBox 'Не удалось скопировать. Выделите и скопируйте ключ вручную.' }
})
[void]$form.ShowDialog()
