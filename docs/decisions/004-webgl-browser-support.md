# 004: Require WebGL for the battlefield

The maintainers chose WebGL-only support for the desktop game. Phaser 4 deprecates its Canvas renderer and recommends WebGL for new projects; maintaining both battlefield renderers adds divergent rendering behavior and validation work. See the [Phaser migration guidance](https://github.com/phaserjs/phaser/blob/master/changelog/v4/4.0/MIGRATION-GUIDE.md#2-canvas-renderer-deprecated).

Startup selects Phaser.WEBGL and passes the successfully acquired context to the game. A null, rejected or already-lost context shows concise support guidance and a keyboard-accessible Retry before match controls or loops are installed. Existing runtime context-loss handling remains Phaser's responsibility.

This requires the WebGL API, not WebGL 2 specifically. Canvas 2D remains useful for the minimap, text and sprite-baking tools. Baked artwork and simulation contracts are unchanged.

Headless verification and live capture use isolated Chromium's software WebGL implementation. Both viewport sizes, the complete-match gate and all existing gameplay assertions remain. Development and production additionally test supported startup, actual disabled WebGL, rejected/lost contexts and retry recovery. Canvas battlefield feature parity is outside the supported-platform contract.
