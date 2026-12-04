visitor: none
engineering: The canvas buffer renderer can split a big squares fill into fills whose device pixels never meet (off by default: Chrome moves some edge pixels, an owner call); card-time times it, the squares probe checks no pixel gets two fills, and a Node check covers every squares card (#434, #519).
