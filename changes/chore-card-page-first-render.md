visitor: A card's page answers taps sooner while it first loads: the card shows first and its side panel follows a moment later.
engineering: A cold card page commits its top bar and card first and mounts the side panel (`CardRail`) in a transition, so React renders it in slices; the static rail copy keeps the panel's words on a phone until it draws (#794).
