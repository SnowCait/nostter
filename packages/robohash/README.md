# @nostter/robohash

Client-side Robohash set4 avatars. The source export uses Web Crypto and Canvas.
Vite serves the WebP layers as static assets. Rendering loads the five selected layers.

## Code

The URL handling and part selection are based on [Robohash](https://github.com/e1ven/Robohash/tree/52cb1525d83306652b79ac440e94cdd45e22a43a).
The upstream README credits the Python code as Copyright (c) 2011. See [LICENSE](LICENSE)
for the upstream MIT license and its Copyright (c) 2013 notice.

## Artwork

**Cat Avatar Generator** artwork by **David Revoy**, licensed under
[Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/).
See the [original Cat Avatar Generator](https://www.peppercarrot.com/extras/html/2016_cat-generator/README.php)
and the [Robohash set4 source files](https://github.com/e1ven/Robohash/tree/52cb1525d83306652b79ac440e94cdd45e22a43a/robohash/sets/set4).

The 66 layers were resized from 1024×1024 to 120×120 with Pillow's Lanczos filter
and encoded as lossless WebP. The original PNGs contain a standard sRGB color
profile with the notice "Copyright Apple Inc., 2017". The bundled WebP layers
use implicit sRGB.
