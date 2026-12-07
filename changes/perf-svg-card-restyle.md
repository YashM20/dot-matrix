visitor: Switching themes on boards with many still cards is quicker, because each card now draws its dots as a few shapes.
engineering: renderSVG writes one path per colour with a subpath per dot instead of a use element per dot, so the components board's SVG cards go from about 10,100 elements to 58 and a theme change restyles far fewer nodes (follow-up to #578 and #581).
