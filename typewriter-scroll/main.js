// Keeps the line being written at one height of the page. The app does the scrolling.

let on = propo.settings.start;
let started = propo.settings.start;

/** The height as a fraction of the page, from the setting such as "40%". */
function height(settings) {
	const percent = Number.parseFloat(String(settings.height));
	return Number.isFinite(percent) ? Math.min(Math.max(percent, 0), 100) / 100 : 0.4;
}

function hold() {
	propo.holdCaret(on ? height(propo.settings) : null);
}

hold();

propo.addCommand({
	id: "toggle",
	name: "Toggle Typewriter Scroll",
	run() {
		on = !on;
		hold();
	},
});

// Only a change of the switch itself turns it on or off again.
propo.onSettings((settings) => {
	if (settings.start !== started) on = started = settings.start;
	hold();
});
