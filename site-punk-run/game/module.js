var APP_WASM = app_paths().app_wasm
var CANVAS_ID = "canvas"
var CONSOLE_ID = "output"

/*** module helpers ***/

function available_dims()
{
    let res = { width: 300, height: 200 };
	
	width = window.innerWidth;
	height = window.innerHeight;

	if (DEVICE.is_mobile)
	{
		if (height > width) // portrait
		{
			width = Math.min(DEVICE.width, DEVICE.height)
			height = Math.max(DEVICE.width, DEVICE.height)
		}
		else // landscape
		{
			width = Math.max(DEVICE.width, DEVICE.height)
			height = Math.min(DEVICE.width, DEVICE.height)
		}
	}	

    const calc_h = function(ele)
    {
        if (!ele)
        {
            return 0;
        }

        let h = ele.offsetHeight;
        let style = getComputedStyle(ele);

        let prop = style.paddingTop;
        h += prop ? parseFloat(prop) : 0;

        prop = style.paddingTop;
        h += prop ? parseFloat(prop) : 0;

        prop = style.MarginTop;
        h += prop ? parseFloat(prop) : 0;

        prop = style.MarginBottom;
        h += prop ? parseFloat(prop) : 0;

        return h;
    };

	const header = document.getElementById("header-container");

	if (header)
	{
		width = Math.min(width, header.offsetWidth);

		height -= calc_h(header);
		height -= 40;  // game section padding
		height -= 150; // gamepad section height
		height -= 20;  // gamepad margin
		height -= 30;  // bottom
	}	

	res.width = Math.round(0.9 * width);
	res.height = height

    return res;
}


function app_gamepad_button_input(app /* wasmExports */, btn_code/*: string*/, is_down/*: boolean*/)
{
	if (!app['gamepad_button_input'])
	{
		console.error("Module gamepad not enabled");
		return;
	}

	const c = btn_code.charCodeAt(0);

	const res = app.gamepad_button_input(c, is_down ? 1 : 0)/* as number*/;

	if (res !== c)
	{
		console.error(`Gamepad ${btn_code} not supported`);
	}
}


function mount_gamepad_button(app /* wasmExports */, btn_id/*: string*/, btn_code/*: string*/, active/*: boolean*/)
{
	let btn = document.getElementById(btn_id);
    if (!btn)
    {
        console.log(`Button ${btn_id} not found`);
        return;
    }

    if (!active)
    {
        btn.disabled = true;
        return;
    }
    
	const btn_pressed = (e/*: Event*/)=>{ e.preventDefault(); app_gamepad_button_input(app, btn_code, true); };
	const btn_released = (e/*: Event*/)=>{ e.preventDefault(); app_gamepad_button_input(app, btn_code, false); };

	btn.addEventListener("mousedown", btn_pressed);

	btn.addEventListener("mouseup", btn_released);
    btn.addEventListener("mouseout", btn_released);

	btn.addEventListener("touchstart", btn_pressed);
	btn.addEventListener("touchend", btn_released);
}


function on_module_loaded(app /* wasmExports */)
{
    const state = (app["get_web_gamepad"]) ? app.get_web_gamepad() : 0;
    
    const has_console = (state & (1 << 0)) > 0;
    const has_gamepad = (state & (1 << 1)) > 0;

	const has_btn_up    = (state & (1 << 2)) > 0;
	const has_btn_down  = (state & (1 << 3)) > 0;
	const has_btn_left  = (state & (1 << 4)) > 0;
	const has_btn_right = (state & (1 << 5)) > 0;

	const has_btn_a = (state & (1 << 6)) > 0;
	const has_btn_b = (state & (1 << 7)) > 0;
	const has_btn_x = (state & (1 << 8)) > 0;
	const has_btn_y = (state & (1 << 9)) > 0;

	let gpd = {
		console: has_console,
		gamepad: has_gamepad,
		btn_up: has_btn_up,
		btn_down: has_btn_down,
		btn_left: has_btn_left,
		btn_right: has_btn_right,
		btn_a: has_btn_a,
		btn_b: has_btn_b,
		btn_x: has_btn_x,
		btn_y: has_btn_y 
	}

	console.log("Gamepad:", gpd)

    if (!has_gamepad)
    {
        return;
    }

    mount_gamepad_button(app, "gamepad-button-up",    "up",    has_btn_up);
    mount_gamepad_button(app, "gamepad-button-down",  "down",  has_btn_down);
    mount_gamepad_button(app, "gamepad-button-left",  "left",  has_btn_left);
    mount_gamepad_button(app, "gamepad-button-right", "right", has_btn_right);
    mount_gamepad_button(app, "gamepad-button-A", "A", has_btn_a);
    mount_gamepad_button(app, "gamepad-button-B", "B", has_btn_b);
    mount_gamepad_button(app, "gamepad-button-X", "X", has_btn_x);
    mount_gamepad_button(app, "gamepad-button-Y", "Y", has_btn_y);
}


/*** module ***/

var odinMemoryInterface = new odin.WasmMemoryInterface();
odinMemoryInterface.setIntSize(4);
var odinImports = odin.setupDefaultImports(odinMemoryInterface);

// The Module is used as configuration for emscripten.
var Module = {

	// This is called by emscripten when it starts up.
	instantiateWasm: (imports, successCallback) => {
		const newImports = {
			...odinImports,
			...imports
		}

		return WebAssembly.instantiateStreaming(fetch(APP_WASM), newImports).then(function(output) {
			var e = output.instance.exports;
			odinMemoryInterface.setExports(e);
			odinMemoryInterface.setMemory(e.memory);
			return successCallback(output.instance);
		});
	},

	// This happens a bit after `instantiateWasm`, when everything is
	// done setting up. At that point we can run code.
	onRuntimeInitialized: () => {
		var e = wasmExports;
		
		e._start(); // Calls any procedure marked with @init				
		e.main_start();

		function send_resize() {
			let dims = available_dims()
			e.web_window_size_changed(dims.width, dims.height);
		}

		window.addEventListener('resize', function(event) {
			send_resize();
		}, true);

		// This can probably be done better: Ideally we'd feed the
		// initial size to `main_start`. But there seems to be a
		// race condition. `canvas` doesn't have it's correct size yet.
		send_resize();

		on_module_loaded(e)

		//e.gamepad_button_input()

		// Runs the "main loop".
		function do_main_update() {
			if (!e.main_update()) {
				e.main_end();

				// Calls procedures marked with @fini
				e._end();
				return;
			}
			window.requestAnimationFrame(do_main_update);
		}

		window.requestAnimationFrame(do_main_update);
	},

	print: (function() {
		var element = document.getElementById(CONSOLE_ID);
		if (element) element.value = ''; // clear browser cache
		return function(text) {
			if (arguments.length > 1) text = Array.prototype.slice.call(arguments).join(' ');
			console.log(text);
			if (element) {
				element.value += text + "\n";
				element.scrollTop = element.scrollHeight; // focus on bottom
			}
		};
	})(),

	canvas: (function() {
		return document.getElementById(CANVAS_ID);
	})()
};