visitor: With reduced motion on, KNOCK and HOPLINE now play after a tap, and the card goes still again when the game ends.
engineering: A game card can declare `playing`, so the card host runs its clock under reduced motion while a started game lasts; wired for KNOCK and HOPLINE, with a Node check and an arcade probe (#495, PR to follow).
