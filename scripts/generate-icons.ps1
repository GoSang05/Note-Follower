# Recreate the app icons from the repository's simple geometric music mark.
Add-Type -AssemblyName System.Drawing
$publicDirectory = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../public'))
foreach ($iconSize in @(192, 512)) {
  $bitmap = [System.Drawing.Bitmap]::new($iconSize, $iconSize)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.Clear([System.Drawing.ColorTranslator]::FromHtml('#123e39'))
  $brush = [System.Drawing.SolidBrush]::new([System.Drawing.ColorTranslator]::FromHtml('#c5efad'))
  $pen = [System.Drawing.Pen]::new($brush, [single]($iconSize * 0.06))
  $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $scale = $iconSize / 192.0
  $graphics.DrawLine($pen, [single](87*$scale), [single](121*$scale), [single](87*$scale), [single](54*$scale))
  $graphics.DrawLine($pen, [single](87*$scale), [single](54*$scale), [single](146*$scale), [single](42*$scale))
  $graphics.DrawLine($pen, [single](146*$scale), [single](42*$scale), [single](146*$scale), [single](109*$scale))
  $graphics.FillEllipse($brush, [single](46*$scale), [single](108*$scale), [single](46*$scale), [single](34*$scale))
  $graphics.FillEllipse($brush, [single](105*$scale), [single](96*$scale), [single](46*$scale), [single](34*$scale))
  $bitmap.Save((Join-Path $publicDirectory "icon-$iconSize.png"), [System.Drawing.Imaging.ImageFormat]::Png)
  $pen.Dispose(); $brush.Dispose(); $graphics.Dispose(); $bitmap.Dispose()
}
