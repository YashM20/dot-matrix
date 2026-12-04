visitor: SQUARES draws faster while AMMANN is on screen, with the same pixels.
engineering: The canvas buffer renderer splits a big squares fill into fills whose device pixels never meet, the same pixels drawn faster; a Node check and the squares probe guard it (#434).
