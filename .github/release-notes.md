## What's new in 0.22

- **McNemar's test**, **Cramér's V and Phi**, **Scheirer-Ray-Hare**, **Schild analysis (pA2)**, the **operational model** and **EC10 to EC90** values; power for correlation and McNemar.
- **Figure pages at journal sizes** with panel letters, **effect sizes beside stars**, and checks with one-click fixes.
- **Paste with preview**, saved **cleaning steps**, **project versions**, methods applied to several tables, and **command-line export** (`--export file.gstat --out folder`).

## Which file do I download?

| Computer | File |
|---|---|
| Windows (most PCs) | `Graph-stat-…-win-x64.exe` |
| Windows on ARM (Surface Pro X, Snapdragon laptops) | `Graph-stat-…-win-arm64.exe` |
| Mac with Apple Silicon (M1, M2, M3, M4 and later) | `Graph-stat-…-mac-arm64.dmg` |
| Mac with an Intel processor | `Graph-stat-…-mac-x64.dmg` |
| Ubuntu, Debian, Linux Mint, Pop!_OS | `Graph-stat-…-linux-amd64.deb` |
| Fedora, RHEL, Rocky, AlmaLinux, openSUSE | `Graph-stat-…-linux-x86_64.rpm` |
| Any other Linux | `Graph-stat-…-linux-x86_64.AppImage` |
| Linux on ARM (Raspberry Pi 4/5 with 64-bit OS, ARM laptops) | the `arm64` / `aarch64` versions of the files above |

The `.zip` and `.tar.gz` files are the same app without an installer. "Source code" is the app's source.

## First launch

The installers are not code-signed, so your computer will warn you the first time:

- **Windows**: on "Windows protected your PC", click **More info**, then **Run anyway**.
- **Mac**: open the `.dmg` and drag Graph stat to Applications. The first time, right-click Graph stat in Applications and choose **Open**, then **Open** again. If macOS says the app "is damaged", open Terminal and run `xattr -cr "/Applications/Graph stat.app"`, then open it again.
- **Linux AppImage**: make the file executable (right-click, Properties, "Allow executing", or `chmod +x Graph-stat-*.AppImage`) and double-click it.
