visitor: none
engineering: The `card-time` probe also draws `--gl` cards (default `sq-ammann`) through the WebGL2 dot renderer and compares its time and pixels with the Canvas fill. On CI's SwiftShader the GL draw was slower (80 to 98 ms against 50 to 53 ms) and moved edge pixels by up to 56 levels at 1.25x and 110 at 3x, so sq-ammann keeps its Canvas draw (#707).
