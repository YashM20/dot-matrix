visitor: The home page shows its cards sooner on a phone.
engineering: ALL renders the moment its chunk lands instead of behind React.lazy's 300 ms reveal timer, builds a phone's first page once at its real column count, and deals the order of the day without copying arrays (#650).
