// Original game guides for DigitBox, written for the open-source games in
// data/open-games.json and for DigitBox's own tools. Each guide was checked
// against the game's published source code or tried in the game; keep them
// accurate when a game changes (update `updated` when you re-check one).
//
// Shape: { slug, category: "games" | "help", title, description, updated,
//   intro, play?: { href, label }, sections: [{ heading, paragraphs?, code?,
//   after?, bullets? }] }. `backticks` in text render as inline code.

export const GAME_GUIDES = [
  {
    slug: "elevator-saga-beginners-guide",
    category: "games",
    title: "Elevator Saga for beginners: write your first elevator program",
    description:
      "Elevator Saga is a programming game where you control elevators with JavaScript. Learn how the code works, fix the starter program and build one that clears the first challenges.",
    updated: "December 3, 2026",
    intro:
      "Elevator Saga is a game you play by writing code. People appear on each floor and press buttons; your JavaScript decides where the elevators go. This guide explains how a program is put together, why the starter code fails, and walks through a short program that clears the first few challenges. We tested every example in this guide in the game itself.",
    play: { href: "/projects/elevator-saga", label: "Play Elevator Saga" },
    sections: [
      {
        heading: "How the game works",
        paragraphs: [
          "Each challenge gives you a building with a set number of floors and elevators, and a goal. The first one is a three-storey building with a single elevator, and the goal is to transport 15 people in 60 seconds or less. Later challenges add more floors and elevators, smaller elevators, and different kinds of goals.",
          "You type your program into the editor under the building and press Apply to start the challenge. The buttons beside the timer speed time up or slow it down, which is useful when you want to watch a full minute quickly. Reset puts back the original starter code. The game saves your code in your browser automatically, so closing the tab does not lose your work.",
        ],
      },
      {
        heading: "The shape of a program",
        paragraphs: [
          "Your code is a JavaScript object with two functions. `init` runs once when the challenge starts and receives two arrays: the elevators and the floors. `update` runs again and again during the challenge, but most programs leave it empty. The normal approach is to set up event listeners in `init`: small functions that run when something happens, such as a passenger pressing a button.",
        ],
        code: `{
    init: function(elevators, floors) {
        // Set up your event listeners here
    },
    update: function(dt, elevators, floors) {
        // Runs repeatedly; dt is the game time since the last call
    }
}`,
      },
      {
        heading: "Why the starter code fails",
        paragraphs: [
          "The starter program tells the first elevator to go to floor 0 and then floor 1 every time it has nothing to do. A comment in it even asks \"or did we forget one?\" It did: the first building has three floors, numbered 0, 1 and 2, so the people on the top floor are never collected and the challenge runs out of time.",
          "You could fix that by adding `elevator.goToFloor(2);`, and that is a good first change to try. But an elevator that loops through every floor no matter what is slow. A better program reacts to what people actually want.",
        ],
      },
      {
        heading: "A first program that responds to buttons",
        paragraphs: [
          "There are two kinds of buttons. Passengers inside an elevator press a floor button, which fires the elevator's `floor_button_pressed` event with the floor number. People waiting on a floor press the up or down button, which fires `up_button_pressed` or `down_button_pressed` on that floor. The program below answers all three and sends the elevator back to the ground floor when it is idle.",
        ],
        code: `{
    init: function(elevators, floors) {
        var elevator = elevators[0];

        // Someone inside pressed a floor button: go there.
        elevator.on("floor_button_pressed", function(floorNum) {
            elevator.goToFloor(floorNum);
        });

        // Someone is waiting on a floor: come and get them.
        floors.forEach(function(floor) {
            floor.on("up_button_pressed down_button_pressed", function() {
                elevator.goToFloor(floor.floorNum());
            });
        });

        // Nothing to do: wait at the ground floor.
        elevator.on("idle", function() {
            elevator.goToFloor(0);
        });
    },
    update: function(dt, elevators, floors) {
    }
}`,
        after: [
          "When we ran this, it cleared challenge 1 and challenge 3, but not challenge 2. One elevator serving five floors in the order buttons were pressed wastes too many trips. The next step fixes that.",
        ],
      },
      {
        heading: "Stopping on the way, and using every elevator",
        paragraphs: [
          "Two ideas make a big difference. First, every elevator should run the same logic, so loop over the `elevators` array instead of only using the first one. Second, if a passenger wants floor 3 and the elevator is about to pass floor 3 on its way somewhere else, it should stop there. The `passing_floor` event fires just before an elevator passes a floor, which is the moment to decide. `getPressedFloors()` lists the floor buttons pressed inside the elevator, and `goToFloor(n, true)` jumps a floor to the front of the queue.",
          "For people waiting on floors, the program picks the elevator with the shortest queue that is less than 70% full, using `destinationQueue` and `loadFactor()`.",
        ],
        code: `{
    init: function(elevators, floors) {
        elevators.forEach(function(elevator) {
            elevator.on("floor_button_pressed", function(floorNum) {
                elevator.goToFloor(floorNum);
            });
            elevator.on("idle", function() {
                elevator.goToFloor(0);
            });
            // Let passengers off on the way instead of driving past them.
            elevator.on("passing_floor", function(floorNum, direction) {
                if (elevator.getPressedFloors().indexOf(floorNum) !== -1) {
                    elevator.destinationQueue = elevator.destinationQueue.filter(function(f) { return f !== floorNum; });
                    elevator.goToFloor(floorNum, true);
                }
            });
        });

        // Send the least busy elevator that isn't full.
        function pickElevator() {
            var best = elevators[0];
            elevators.forEach(function(elevator) {
                if (elevator.loadFactor() < 0.7 && elevator.destinationQueue.length < best.destinationQueue.length) {
                    best = elevator;
                }
            });
            return best;
        }

        floors.forEach(function(floor) {
            floor.on("up_button_pressed down_button_pressed", function() {
                pickElevator().goToFloor(floor.floorNum());
            });
        });
    },
    update: function(dt, elevators, floors) {
    }
}`,
        after: [
          "In our tests this version cleared challenges 1, 2, 3 and 5 every time we ran them, and challenge 4 about half the time. The game is random, so the same code can pass once and fail the next run. When a result is close, try it again before rewriting everything.",
        ],
      },
      {
        heading: "Read the goal before you change the code",
        paragraphs: [
          "Not every challenge asks for the same thing, and a strategy that wins one can lose another.",
        ],
        bullets: [
          "Transport a number of people within a time limit (challenges 1 to 5, and several later ones): speed matters most, so keep elevators moving to where people are.",
          "Transport people using a limited number of elevator moves (challenges 6 and 7): every trip counts, so going to a floor the moment one button is pressed is wasteful. Waiting until an elevator has several passengers often scores better.",
          "Transport people while no one waits longer than a set time (challenge 8 onward): fairness matters. A person stuck on the top floor for half a minute fails the challenge even if everyone else is quick.",
          "Some buildings have elevators of different sizes. `maxPassengerCount()` tells you how many people an elevator holds, so you can treat a big one differently.",
        ],
      },
      {
        heading: "Debugging tips",
        bullets: [
          "Change one thing at a time and run it more than once. Random passengers mean a single run can mislead you.",
          "If nothing happens after Apply, your code probably has a syntax error. Open your browser's developer tools (F12 or Ctrl+Shift+I on most computers) and look at the Console for the message and line number.",
          "`console.log()` works inside your listeners and prints to that same console, which is the easiest way to see what your elevators are deciding.",
          "If you modify `destinationQueue` directly, call `elevator.checkDestinationQueue()` afterwards so the change takes effect straight away.",
          "Slow time down when something strange happens. Watching one elevator closely usually shows the mistake.",
        ],
      },
      {
        heading: "Why it's a good way to learn programming",
        paragraphs: [
          "Elevator Saga teaches ideas that real programs use every day: events and listeners, arrays and loops, and functions that make decisions. Because the result is a moving building rather than text in a console, it is easy to see whether your idea worked. The game is open source under the MIT license, and its help page lists every function an elevator and a floor support.",
        ],
      },
    ],
  },

  {
    slug: "shapez-beginners-guide",
    category: "games",
    title: "shapez for beginners: your first factory and the early unlocks",
    description:
      "A beginner's guide to shapez: how the hub, extractors and belts work, what each early level asks for, how to read shape codes, and layout habits that save you from rebuilding.",
    updated: "December 3, 2026",
    intro:
      "shapez is a factory-building game about shapes. You mine simple shapes from the map, then cut, rotate, paint and stack them into whatever the hub asks for. The early levels each introduce one new machine, which makes it a gentle game to learn and a hard one to master. This guide covers the first levels and the habits that make bigger factories easier.",
    play: { href: "/projects/shapez", label: "Play shapez" },
    sections: [
      {
        heading: "The basics: hub, extractors and belts",
        paragraphs: [
          "The hub in the middle of the map shows your current goal: a shape and how many of it to deliver. The map around it is covered in resource patches of shapes and colours. Place an extractor on a patch and it mines that shape, then connect it to the hub with conveyor belts. Each shape that reaches the hub counts towards the goal.",
          "Select a building from the toolbar at the bottom (the number keys pick them too), press R to rotate it before placing, and right-click to remove something. You can drag to lay a long line of belts in one go. Buildings take no materials to place, so experiment freely: removing and rebuilding costs nothing but time.",
        ],
      },
      {
        heading: "What the first levels ask for",
        paragraphs: [
          "Each level unlocks a machine, and the next level needs it. The exact number of shapes required depends on the version you play, but the order is the same.",
        ],
        bullets: [
          "Level 1, full circles: connect a circle patch to the hub. Completing it unlocks the cutter and the trash.",
          "Level 2, half circles: the cutter splits a shape down the middle into a left and a right half. The hub wants only one half, so send the other output to a trash, or the cutter will back up and stop.",
          "Level 3, rectangles: find a rectangle patch. This unlocks the balancer, which splits one belt into two or merges two into one.",
          "Level 4, half rectangles: cut rectangles the same way you cut circles. This unlocks the rotator.",
          "Level 5, the top half of a circle: cut a circle, then rotate the left half a quarter turn clockwise so it sits on top. This unlocks tunnels, which carry a belt underneath other belts.",
          "Level 6, a single quarter of a circle: cut, rotate, then cut again. This unlocks the painter.",
          "Level 7, red circles: run circles and red colour from a red patch into a painter. This unlocks the counter-clockwise rotator.",
          "Level 8, blue half rectangles: cut rectangles and paint one half blue. This unlocks the colour mixer, and from here the shapes get more complicated.",
        ],
      },
      {
        heading: "How to read shape codes",
        paragraphs: [
          "Every shape has a short code, and you will see them in the community and in the game's own files. A layer is written as four pairs of characters, one pair per quarter, starting at the top-right and going clockwise: top-right, bottom-right, bottom-left, top-left.",
          "In each pair, the first letter is the shape of that quarter and the second is its colour. `--` means the quarter is empty. Layers stacked on top of each other are separated by a colon.",
        ],
        bullets: [
          "Shapes: C circle, R rectangle, S star, W windmill.",
          "Colours: u uncoloured, r red, g green, b blue, y yellow, p purple, c cyan, w white.",
          "`CuCuCuCu` is a full uncoloured circle, the level 1 shape.",
          "`----CuCu` is the left half of a circle: the bottom-left and top-left quarters. That is what the cutter's left output gives you on level 2.",
          "`Cu----Cu` keeps the top-right and top-left quarters, the top half that level 5 asks for.",
          "`RbRb----` is the right half of a rectangle, painted blue, the level 8 shape.",
        ],
      },
      {
        heading: "Upgrades",
        paragraphs: [
          "Besides levels, the hub sells upgrades for belt speed, extraction, processing and painting. They are paid for in shapes too. Upgrades speed up every building of that kind at once, so they are often a better use of shapes than building a second copy of a slow production line. When a level feels slow, check whether an upgrade is within reach.",
        ],
      },
      {
        heading: "Layout habits that save rebuilding",
        bullets: [
          "Keep one shape per belt. Mixing circles and rectangles on the same belt seems tidy until a machine receives the wrong one and the whole line jams.",
          "Leave empty space around your lines. Almost every production line gets longer later, and space is free.",
          "Send unwanted outputs to a trash instead of leaving them blocked. A full output stops the machine, and a stopped machine stops everything before it.",
          "Build near the patches you need, then run one long belt to the hub, rather than running every raw shape to the hub area.",
          "Use balancers to share one busy belt between two slow machines, such as two cutters or two painters.",
          "When something stops, follow the belt backwards from the hub. The first building that has its input full and output empty is usually the problem.",
        ],
      },
      {
        heading: "Saving your factory",
        paragraphs: [
          "shapez runs on its own website and saves your game in your browser's storage for that site. DigitBox shows it inside its player, but browser security keeps DigitBox's save panel from reaching another site's storage, so your progress is saved by shapez itself. Clearing your browser data for shapez.io, or playing in a private window, removes it. The game is open source under the GPL-3.0 license, and the community edition continues its development.",
        ],
      },
    ],
  },

  {
    slug: "a-dark-room-guide",
    category: "games",
    title: "A Dark Room: a spoiler-light guide to the first hours",
    description:
      "How to get started in A Dark Room without spoiling its story: keeping the fire alive, building the village, balancing workers and preparing for the path.",
    updated: "December 3, 2026",
    intro:
      "A Dark Room begins with a single button and a cold room. It slowly grows into a village, a trading economy and a journey into the wilderness, and part of its charm is discovering that for yourself. This guide helps with the early game without describing what you will find later.",
    play: { href: "/projects/a-dark-room", label: "Play A Dark Room" },
    sections: [
      {
        heading: "The room and the fire",
        paragraphs: [
          "You start in a dark, freezing room. Light the fire, then keep stoking it with wood. The fire burns down over time, and the room's temperature follows it, so check back regularly. The game tells you the state of both in short lines of text, from a dead fire to a roaring one and from a freezing room to a hot one.",
          "Soon a stranger stumbles through the door. Keep the fire going while she recovers: once she is well, she becomes the builder, and the builder is the key to everything that follows. Later she will even help keep the fire alive.",
        ],
      },
      {
        heading: "Gathering wood and setting traps",
        paragraphs: [
          "Outside is a silent forest where you gather wood by hand. Wood is used for almost everything at the start, so gather often. The builder's first suggestions use it: traps, which you check for bait, fur, meat and other finds, and a cart, which lets you carry more wood on each trip.",
          "The game names your settlement as it grows. Watch it change from a silent forest to a lonely hut and then to larger and larger villages.",
        ],
      },
      {
        heading: "Huts, villagers and buildings",
        paragraphs: [
          "Huts bring wanderers to live in your village. More huts mean more villagers, and villagers can be given jobs. New buildings unlock new jobs, so building and hiring go hand in hand.",
        ],
        bullets: [
          "A lodge lets villagers hunt, bringing in fur and meat.",
          "A trading post brings nomads who trade with you.",
          "A tannery turns fur into leather, and a smokehouse cures meat so it doesn't spoil.",
          "A workshop lets the builder make finer things, such as better tools and gear.",
          "Later buildings, such as a steelworks and an armoury, unlock stronger materials and equipment.",
        ],
      },
      {
        heading: "Balancing your workers",
        paragraphs: [
          "Every worker produces something and many consume something. Gatherers bring in wood. Hunters and trappers bring in meat and other goods. The tanner and the charcutier turn raw materials into leather and cured meat, using up fur, meat and wood as they go. Miners and other skilled workers appear as you build more.",
          "The store shows how each resource is changing over time. If a number is going down, it will eventually run out and the workers who depend on it will stop. A good habit is to move one worker at a time and wait a little to see the effect, rather than reassigning everyone at once. Keep enough gatherers working: almost every building needs wood.",
        ],
      },
      {
        heading: "Preparing for the path",
        paragraphs: [
          "Eventually the game opens a dusty path out into the world. Going out is risky, so prepare before you leave. You need food and water to travel, and the builder can make things that help: containers that carry more water, bags that carry more supplies, torches for dark places, weapons and armour.",
        ],
        bullets: [
          "Take more cured meat and water than you think you need. Running out far from the village is the most common way to lose a trip.",
          "Bigger bags and water containers matter more than almost anything else early on.",
          "If a trip goes badly, you lose what you carried, not your village. Learn from it and go again better prepared.",
        ],
      },
      {
        heading: "Events and patience",
        paragraphs: [
          "Visitors and events appear from time to time: some are friendly, some ask for help, and some cost you resources. Read each one carefully before you click, because your choices matter.",
          "A Dark Room is meant to be played slowly, in short visits. It keeps going while the tab is open, so leaving it running while your fire and workers do their jobs is part of the game.",
        ],
      },
      {
        heading: "Saving your game",
        paragraphs: [
          "The game saves itself in your browser's storage on its own website, and it has its own save menu where you can export your progress as text and import it later. Because it runs on its creator's site, DigitBox's save panel can't reach that storage, so use the game's export if you want a backup. A Dark Room is open source under the MPL-2.0 license.",
        ],
      },
    ],
  },

  {
    slug: "sandspiel-elements-guide",
    category: "games",
    title: "Sandspiel elements: what every material does",
    description:
      "A guide to every element in Sandspiel, the falling-sand sandbox: how sand, water, fire, lava, plants, cloners, mites and the rest behave and react with each other.",
    updated: "December 3, 2026",
    intro:
      "Sandspiel is a falling-sand game: a box of tiny particles, each following a few simple rules. Pour in sand, water, fire or plants and watch them pile up, flow, burn and grow. Because every element reacts with the others, there is always something new to try. This guide describes what each element does, based on the game's own source code.",
    play: { href: "/projects/sandspiel", label: "Play Sandspiel" },
    sections: [
      {
        heading: "How to play",
        paragraphs: [
          "Pick an element from the buttons and draw in the box. You can change the brush size, erase, and use the wind tool to push particles around. There is no goal: it is a sandbox for experiments. Sandspiel also has a community page where people share their creations.",
        ],
      },
      {
        heading: "Solids and powders",
        bullets: [
          "Wall: never moves and is not affected by anything, not even acid. Use it to build containers.",
          "Sand: falls and piles up in slopes. It sinks through water.",
          "Dust: falls like sand, but it is explosive. Fire spreads into it at once, and a burst of pressure turns it into fire, which makes chain reactions.",
          "Stone: falls straight down and sinks through water, oil, gas and acid. Stones resting against each other can form arches and bridges that hold up. A strong blast crumbles stone into sand.",
          "Wood: stays where you draw it. Fire or lava sets it burning, and burning wood throws off flames for a while before it is used up. Water puts it out.",
          "Ice: freezes nearby water, slowly spreading, and melts back into water near fire or lava.",
        ],
      },
      {
        heading: "Liquids and gas",
        bullets: [
          "Water: flows and spreads sideways to find its level. It sinks below oil. It puts out fire and burning wood, and it helps plants and seeds grow.",
          "Oil: flows like water but floats on top of it. It is flammable: fire or lava sets it alight.",
          "Lava: flows slowly and sets fire to things around it. Where lava meets water, it cools into stone.",
          "Acid: falls and eats through almost everything it touches, except walls and other acid.",
          "Gas: drifts and spreads through the air. It is flammable, so a spark turns a cloud of gas into a burst of fire.",
          "Fire: burns briefly and flickers upwards. It spreads into gas and dust, lights wood, oil, plants and seeds, and goes out in water.",
        ],
      },
      {
        heading: "Living things",
        bullets: [
          "Plant: grows when it touches water, spreading into the space around it. It burns easily.",
          "Seed: falls until it lands on sand, a plant or fungus, and grows into a plant when it gets water.",
          "Fungus: spreads over surfaces and grows especially well along wood. Like plants, it burns.",
          "Mite: tiny hopping creatures. They burrow through plants, wood and seeds, eat dust, and slide across ice. Fire, lava, water and oil kill them, and very crowded mites die off too.",
        ],
      },
      {
        heading: "Special elements",
        bullets: [
          "Cloner: draw a cloner, then let any element touch it. From then on it keeps producing that element. A cloner fed water makes a fountain; one fed lava makes a volcano.",
          "Rocket: launches into the air spraying a material behind it. It sprays sand unless another element touches it first, in which case it uses that one.",
        ],
      },
      {
        heading: "Experiments to try",
        bullets: [
          "Build a wall cup, fill it with water, then pour oil on top. Light the oil and watch the water underneath stay put.",
          "Put a seed on sand, add a few drops of water, and see how far the plant spreads. Then set it on fire.",
          "Make a long trail of dust and light one end.",
          "Pour lava into a pool of water and build an island of stone.",
          "Draw a cloner and drop a single grain of sand on it. Then try it with acid, carefully.",
          "Build a stone arch over a gap, then knock out the supports to see whether it holds.",
        ],
      },
      {
        heading: "About the game",
        paragraphs: [
          "Sandspiel was made by Max Bittker and is open source under the MIT license. Its simulation is written in Rust and compiled to WebAssembly, which is why it can run so many particles smoothly in a browser. Reading its element rules is a good introduction to how simple rules create complicated behaviour, the same idea behind cellular automata.",
        ],
      },
    ],
  },

  {
    slug: "particle-clicker-physics-guide",
    category: "games",
    title: "Particle Clicker: how to play, and the real physics behind it",
    description:
      "Particle Clicker is an incremental game about particle physics, made at CERN. Learn how the game works and what each discovery you research actually was.",
    updated: "December 3, 2026",
    intro:
      "Particle Clicker looks like a simple clicking game, but every discovery in it is real. It was made over a single weekend at the 2014 CERN Webfest to teach the history of particle physics, and its research list runs from the 1960s to discoveries made at the Large Hadron Collider. This guide explains how the game works, then what each of those discoveries means.",
    play: { href: "/projects/particle-clicker", label: "Play Particle Clicker" },
    sections: [
      {
        heading: "How the game works",
        paragraphs: [
          "Click the detector to collect data. Data is spent on research: each research topic costs data and earns your lab reputation, and every level of a topic costs more than the last. Your lab receives grants as it goes, and they grow with your reputation. Funding pays for staff, from cheap and enthusiastic master's students up to postdocs, professors and Nobel laureates, with summer students as a joke at the very top of the price list. Staff collect data for you automatically, so after a while the lab runs itself and you spend your time choosing what to research and who to hire.",
          "As you level up a research topic, the game unlocks more of its explanation, written by physicists. Reading them is the real reward.",
        ],
      },
      {
        heading: "Tips",
        bullets: [
          "Hire your first students early. Automatic data adds up much faster than clicking.",
          "Research costs rise with every level, so spreading levels across several topics is often cheaper than pushing one very high.",
          "Look at what each hire costs compared with the data it brings in. The most expensive staff are not always the best value at first.",
          "The game saves in your browser. It runs on CERN's site, so DigitBox's save panel can't back it up.",
        ],
      },
      {
        heading: "The discoveries you research",
        paragraphs: [
          "The research list follows the history of the Standard Model, the theory that describes the known fundamental particles and three of the four forces.",
        ],
        bullets: [
          "CP violation (1964): physicists James Cronin and Val Fitch found that particles called neutral kaons do not behave exactly like a mirror-image version of their antiparticles. This tiny difference between matter and antimatter is part of the puzzle of why the universe is made of matter at all.",
          "J/ψ (1974): a new particle found at the same time by two teams, at SLAC in California and Brookhaven in New York, which is why it has a double name. It showed that a fourth quark, charm, exists, and the sudden change in physics became known as the November Revolution.",
          "The tau lepton (1975): a heavy cousin of the electron, discovered by Martin Perl's team at SLAC. It was the first particle of a third generation of matter.",
          "The beauty quark (1977): also called the bottom quark, found at Fermilab near Chicago. Together with the tau, it pointed to a whole third generation of particles.",
          "Gluons (1979): the particles that carry the strong force that holds quarks together. Experiments at the PETRA collider at DESY in Hamburg saw collisions that sprayed out three jets of particles instead of two, and the third jet was the mark of a gluon.",
          "The W and Z bosons (1983): the carriers of the weak force, responsible for some kinds of radioactive decay. They were found at CERN, and Carlo Rubbia and Simon van der Meer received the 1984 Nobel Prize in Physics for the work.",
          "B oscillation (1987): particles called neutral B mesons can turn into their own antiparticles and back again. The ARGUS experiment at DESY saw it happen far more often than expected, an early hint that the top quark is very heavy.",
          "The top quark (1995): the heaviest known elementary particle, about as heavy as an atom of gold, found by the CDF and DØ experiments at Fermilab's Tevatron.",
          "The Higgs boson (2012): proposed in 1964 to explain how particles get mass, and found 48 years later by the ATLAS and CMS experiments at CERN's Large Hadron Collider. The game's description jokes about how long the search took.",
          "Ξb′⁻ and Ξb*⁻ (2014): two new baryons, particles made of three quarks including a beauty quark, discovered by the LHCb experiment at CERN in 2014, the same year the game was made.",
        ],
      },
      {
        heading: "Why a clicker game?",
        paragraphs: [
          "Incremental games are all about slow progress that builds on itself, which is a fair picture of real research: each discovery depends on the data, people and ideas that came before it. Particle Clicker is open source under the MIT license, so teachers and students can see exactly how it is built and even translate or extend it.",
        ],
      },
    ],
  },

  {
    slug: "learn-to-code-with-games",
    category: "games",
    title: "Learning to code with browser games",
    description:
      "Games that teach real programming ideas, from Elevator Saga's JavaScript to Cube Composer's functions, plus how to learn from the source code of the open-source games on DigitBox.",
    updated: "December 3, 2026",
    intro:
      "Some games are about code, and many more are made of code you are allowed to read. Both are good ways to learn programming, because you can see straight away whether an idea works. This guide covers the coding and maths games on DigitBox and how to start learning from real game source code.",
    sections: [
      {
        heading: "Elevator Saga: real JavaScript",
        paragraphs: [
          "In Elevator Saga you write actual JavaScript to control elevators in a building. It teaches event listeners, arrays, loops and functions that make decisions, and the challenges get harder as you improve. It suits people who know a little programming, or who are happy to learn by experimenting. Our Elevator Saga beginner's guide walks through a first program step by step.",
        ],
      },
      {
        heading: "Cube Composer: thinking in functions",
        paragraphs: [
          "Cube Composer is a puzzle game inspired by functional programming. Each level shows a wall of coloured cubes and a target pattern. You build a list of functions that transform the wall step by step, and the puzzle is solved when the result matches the target.",
          "The first chapter introduces the ideas one at a time. `map` changes every cube of one colour into another, `reject` removes every cube of a colour, and `stack` adds cubes. Later levels need several functions in the right order, which is called function composition. These are the same ideas programmers use when they transform lists of data in languages such as JavaScript, Python and Haskell. The game itself is written in PureScript, a functional language.",
          "You don't need to know any programming to play it. It is a good first step towards thinking about programs as a series of transformations.",
        ],
      },
      {
        heading: "Primeshooter: maths practice at speed",
        paragraphs: [
          "Primeshooter isn't a coding game, but it trains a skill programmers use all the time. Numbers fall from the top of the screen, and you destroy each one by shooting it with its prime factors. It is fast-paced practice in breaking numbers down, which is the same thinking behind many classic programming exercises.",
        ],
      },
      {
        heading: "Reading real game code",
        paragraphs: [
          "Every game in DigitBox's open-source section links to its source code from the Saves panel in the player. Reading a real game is one of the best ways to learn, as long as you start small.",
        ],
        bullets: [
          "Start with a small game. Radius Raid was made for js13kGames, a competition where the whole game has to fit in 13 kilobytes once zipped, so there isn't much code to read. Clumsy Bird is also small and easy to follow.",
          "Find the game loop first. Most browser games call `requestAnimationFrame` again and again, and each call updates every object and then draws the screen. Once you've found it, everything else hangs off it.",
          "Then find the input code: search for `keydown`, `click` or `touchstart` to see how the game reacts to you.",
          "Look at how collisions are checked. Many simple games just test whether two rectangles overlap.",
          "Make one small change and see what happens. Download the code, change how high the player jumps or how fast enemies move, and open it in your browser. Breaking things on purpose is part of learning.",
        ],
      },
      {
        heading: "What the licenses let you do",
        paragraphs: [
          "Open-source licenses are what make this allowed. Every license on the games DigitBox lists lets you read, run and change the code. If you share a changed version, follow the license: permissive licenses such as MIT ask you to keep the original copyright notice, while licenses such as the GPL ask you to share your changes under the same license. Our guide to open-source games explains the differences.",
        ],
      },
      {
        heading: "Tips for learning",
        bullets: [
          "Play the game first, so you know what the code is supposed to do.",
          "Keep notes on what each file seems to be for. Real projects are spread over many files, and a map helps.",
          "Use your browser's developer tools. The Console shows errors, and you can add `console.log()` lines to see values change while you play.",
          "Don't worry about understanding everything. Even experienced programmers read new code a piece at a time.",
        ],
      },
    ],
  },

  {
    slug: "open-source-games-explained",
    category: "help",
    title: "Open-source games on DigitBox: what they are and how we choose them",
    description:
      "What open-source game licenses mean, how DigitBox picks and credits the open-source games in its catalogue, and why they play from their creators' own websites.",
    updated: "December 3, 2026",
    intro:
      "The games at the top of DigitBox's catalogue, right after Minecraft, are open source: their creators publish the code and let anyone play, study and share it under a license. This guide explains what that means, how DigitBox picks them, and where to find each game's credits.",
    sections: [
      {
        heading: "What \"open source\" means",
        paragraphs: [
          "An open-source game is one whose source code is published under a license that lets anyone use, study, change and share it. The license is the important part: code being visible online doesn't by itself give anyone permission to copy it. Open-source licenses grant that permission in writing, with a few conditions.",
          "Some games also license their art and music openly, and some keep the code open while the art has its own terms. DigitBox only lists games where the creators allow the game to be played and shared.",
        ],
      },
      {
        heading: "The licenses you'll see",
        bullets: [
          "MIT, BSD, ISC and Apache 2.0 are permissive licenses. You can do almost anything with the code, including use it in your own projects, as long as you keep the original copyright and license notice. Apache 2.0 also covers patents.",
          "The GPL family (GPL-2.0 and GPL-3.0) is copyleft. You can use and change the code, but if you share a changed version, you have to share its source code under the same license.",
          "AGPL-3.0 is the GPL with one more rule for software run over a network: if you run a changed version as an online service, you have to offer its source to the people using it.",
          "MPL-2.0 is a lighter copyleft that applies file by file: changes to the original files must stay open, but they can be combined with other code.",
          "The Unlicense puts the work in the public domain as far as the law allows, with no conditions at all.",
        ],
      },
      {
        heading: "How DigitBox chooses games",
        paragraphs: [
          "Every open-source game on DigitBox meets these rules:",
        ],
        bullets: [
          "It has a clear open-source license from its creators. Games under \"non-commercial only\" licenses are left out, because DigitBox shows ads.",
          "It doesn't copy another company's characters, art, music or levels. Many fan-made clones of famous games are open source in code but still use art that belongs to someone else, and those are left out.",
          "It is suitable for a general audience, including younger players.",
          "It works in a browser without an account, over a secure (HTTPS) connection.",
          "It is hosted by its creators or project, and that website allows it to be shown inside DigitBox. We tested each one before adding it.",
        ],
      },
      {
        heading: "Credits and source code",
        paragraphs: [
          "Open a game and select Saves in the player's toolbar. For open-source games, the panel shows who made the game, its license, a link to its source code, and a link to open it on its own website. Creators deserve the credit, and the source link is the place to report bugs or suggest improvements to the game itself.",
        ],
      },
      {
        heading: "Why they play from their creators' websites",
        paragraphs: [
          "DigitBox doesn't copy these games onto its own servers. Each one loads from the website its creators chose, inside DigitBox's player. This means you always get the creator's latest version, and the creators keep control of their game.",
          "It also has one side effect: because the game runs on another site, browser security stops DigitBox's save panel from reading its storage. Your progress is still saved, by the game itself on its own site, but DigitBox can't back it up or move it between devices. Some games have their own export option: A Dark Room's \"save.\" link at the bottom of the screen exports your progress as text.",
          "Occasionally a creator moves their game or changes their website so it can no longer be shown inside other sites. If a game stops loading, the Saves panel's \"Open on its own site\" link still works, and we review the catalogue when that happens.",
        ],
      },
      {
        heading: "Suggest a game",
        paragraphs: [
          "Know an open-source browser game that meets the rules above? Send the game's website and source code link through the DigitBox issue tracker. Games made by younger developers are welcome too, as long as they have a license.",
        ],
      },
    ],
  },

  {
    slug: "digitbox-browser-guide",
    category: "help",
    title: "Using the DigitBox browser: tabs, safe search and pop-out windows",
    description:
      "How the DigitBox browser works: tabs, Kiddle and Bing SafeSearch, why some websites open in their own window, and what the browser does and doesn't do.",
    updated: "December 3, 2026",
    intro:
      "The Browser in DigitBox's sidebar lets you visit other websites without leaving DigitBox, with tabs, an address bar and kid-safe search. Some websites don't allow themselves to be shown inside another site, so the browser opens those in their own window instead. This guide explains how it all works and why.",
    sections: [
      {
        heading: "Getting around",
        bullets: [
          "Type a website address, such as wikipedia.org, or a search into the address bar and press Enter. Anything that isn't an address is searched.",
          "Use the back, forward and reload buttons beside the address bar, just like a normal browser.",
          "Open up to twelve tabs with the + button. Your tabs stay open if you reload the page, and close when you close the DigitBox tab.",
          "The start page in each new tab has quick links to sites that work well inside DigitBox, such as Wikipedia, Desmos, GeoGebra, Excalidraw, Photopea and OpenStreetMap.",
          "The fullscreen button gives the current website the whole screen.",
        ],
      },
      {
        heading: "Search engines",
        paragraphs: [
          "Searches use Kiddle by default, a search engine built for children that filters results and puts child-friendly pages first. You can switch to Bing, which DigitBox always uses with strict SafeSearch on. The browser remembers your choice on that device.",
          "Some popular search engines, including Google and DuckDuckGo, don't allow themselves to be shown inside other websites at all, so they aren't offered.",
        ],
      },
      {
        heading: "Why some sites open in their own window",
        paragraphs: [
          "Websites can tell browsers not to show them inside a frame on another site. They do it with a header called X-Frame-Options, or with a rule called frame-ancestors in their content security policy. Many big sites send these, because it protects their users from a trick called clickjacking, where a page is hidden under another site's buttons.",
          "Your browser follows those rules, and DigitBox respects them. When you visit a site, DigitBox checks its headers first. If the site doesn't allow framing, the browser shows a card with an \"Open in a window\" button that opens the site in a separate window, where it works normally. Well-known sites that always refuse, such as YouTube and Google, open in their window straight away.",
          "Sites that only use plain HTTP, not HTTPS, also open in their own window. DigitBox uses a secure connection, and browsers block insecure pages from loading inside a secure one.",
        ],
      },
      {
        heading: "If a window doesn't open",
        paragraphs: [
          "Your browser may block the window as a pop-up. Look for a blocked pop-up icon in the address bar, allow pop-ups for DigitBox, and press \"Open again\". The \"New browser tab\" button opens the same site in a normal tab instead.",
        ],
      },
      {
        heading: "What the DigitBox browser is not",
        paragraphs: [
          "The DigitBox browser is a convenient way to keep websites alongside DigitBox. It isn't a proxy or a VPN, and it doesn't hide what you visit. Websites load directly in your own browser, exactly as they would in a normal tab, so school and home network filters, parental controls and the websites' own rules all still apply. DigitBox's servers only check a website's headers to decide whether it can be shown in a frame; they never load or pass on the page itself.",
          "Pages you open inside the browser are other websites with their own content and privacy policies, not part of DigitBox.",
        ],
      },
      {
        heading: "Privacy",
        paragraphs: [
          "Your tabs are kept in your browser's session storage and your search engine choice in local storage, both on your own device. DigitBox doesn't keep a browsing history for you or your account.",
        ],
      },
    ],
  },
];
