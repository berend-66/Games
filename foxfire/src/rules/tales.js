// The 36 tales. Scene text is final copy from DESIGN.md 4.4. Effects are written in the design's
// vocabulary and parsed once at load: oil +n | oil -n | cap +n | cap -n | find "Name" | reveal | weaken |
// mercy +1 | offer | standoff | risk <p>: <effects> / <effects>
// gate: null | 'dim' | 'bright' | 'spirit:<id>' | 'low' (the lantern is guttering) | 'ghost' (a ghost pact is held)

const RAW = [
  // ---------------- Emberpine Wood ----------------
  { id: 'kiln', region: 0, title: 'The Charcoal Kiln',
    text: 'A kiln stands open in the clearing, still warm. On its lip, a sealed jar. Under the ash, something glows that is not coal.',
    choices: [
      { label: 'Take the jar', fx: 'oil +3', ok: 'The jar is good lamp oil, honestly sealed. Your flame stands up.' },
      { label: 'Bank the kiln for whoever comes next', fx: 'oil -2, find "Burner\'s Thanks", cap +3', ok: 'You bank the coals with your own oil. Your lantern seems to sit deeper in its frame.' },
      { label: 'Sift the ash for the cold glow', gate: 'dim', fx: 'oil +4, find "Kiln-Ember"', ok: 'In the dark the cold glow is easy to find. It slides into your lantern like water.' },
    ] },
  { id: 'treelamp', region: 0, title: 'A Lantern in a Tree',
    text: 'High in a pine hangs a lantern, lit, swaying though there is no wind. No ladder. No footprints.',
    choices: [
      { label: 'Climb for it', fx: 'risk 55: oil +7 / oil -3', ok: 'You reach it, tip its oil into yours, and climb down slower than you went up.', fail: 'A branch gives. You land hard, and your lantern slops oil into the needles.' },
      { label: 'Leave it burning for the next traveller', fx: 'oil +2, find "The High Lamp"', ok: 'You leave it swinging. Somehow your own flame burns easier for it.' },
      { label: 'Find the rope and its fraying knot', gate: 'bright', fx: 'oil +5', ok: 'The knot parts at one cut. The lantern drops into your hands, still lit.' },
    ] },
  { id: 'tally', region: 0, title: 'The Tally Stone',
    text: 'A milestone, half sunk. Under the worn number, scratches: a tally of nights, in many hands.',
    choices: [
      { label: 'Rest your back against it', fx: 'oil +2', ok: 'The stone is warm from somewhere. You rest until your shoulders loosen.' },
      { label: 'Burn your own mark beside theirs', fx: 'oil -2, find "Tally Stone", reveal', ok: 'Your mark smokes into the stone. For a moment you see every path the others took.' },
      { label: 'Lean on it, your flame nearly out', gate: 'low', fx: 'oil +4', ok: 'The stone has kept a little of every lantern that leaned here. It gives you some back.' },
    ] },
  { id: 'mothtoll', region: 0, title: 'Moth Toll',
    text: 'Grey moths settle on the glass by the hundred, drinking the warmth. Your light sinks to a coal.',
    choices: [
      { label: 'Let them drink', fx: 'oil -2, find "Moth-Road", reveal', ok: 'They drink, then lift away in one grey sheet and fly ahead to show you the way.' },
      { label: 'Shake them off; their dust burns well', fx: 'oil +2, cap -1', ok: 'Their dust flares in the glass and burns a good while, and leaves it sooty.' },
      { label: 'Let the Moth speak to them', gate: 'spirit:moth', fx: 'oil +4', ok: 'They know you. They press the glass full of pale, burning dust.' },
    ] },
  { id: 'pedlar', region: 0, title: 'The Sleeping Pedlar',
    text: 'A pedlar sleeps under his cart, hat over his face. Flasks, wicks and a brass shutter hang from the rail.',
    choices: [
      { label: 'Leave light on the step and take a flask', fx: 'oil -3, cap +5', ok: 'You leave a fair measure on his step. The flask you take is deeper than it looks.' },
      { label: 'Lift a flask without the light', fx: 'risk 70: oil +5 / oil -4', ok: 'He snores on. The flask is full and heavy and yours.', fail: 'He coughs. You drop the flask and run, and the running costs you.' },
      { label: 'Wake him and trade road-news', fx: 'oil +2, find "Pedlar\'s Road-Song"', ok: 'He wakes easily, sings you a road-song, and pays for your news in oil.' },
    ] },
  { id: 'windfall', region: 0, title: 'Windfall',
    text: 'A storm-felled pine lies across the path. Resin beads along the break, thick and amber.',
    choices: [
      { label: 'Gather the resin', fx: 'oil +3', ok: 'The resin is sticky and burns sweet. Your lantern drinks it down.' },
      { label: 'Crawl under, where the roots glow', gate: 'dim', fx: 'oil +4', ok: 'Under the roots runs a seam of cold light. You scoop it up and crawl on.' },
      { label: 'Let the Boar charge it', gate: 'spirit:boar', fx: 'oil +3, weaken', ok: 'The trunk splits with a sound that carries. Something ahead heard it, and is worried.' },
    ] },

  // ---------------- The Sallow Marsh ----------------
  { id: 'ferry', region: 1, title: "The Ferryman's Bell",
    text: 'A bell on a post at the edge of black water. The rope is wet. Something on the far bank is waiting for it to ring.',
    choices: [
      { label: 'Ring it and pay the fare', fx: 'oil -2, find "Ferry of Reeds", reveal', ok: 'A low boat comes. The ferryman says nothing, but his pole points out the whole marsh.' },
      { label: 'Wade, lantern held high', fx: 'risk 60: oil +6 / oil -2', ok: 'The water is cold but shallow. On the far bank, a lost flask.', fail: 'You step into nothing and come up gasping, lantern half drowned.' },
      { label: 'Follow the Heron across the stones', gate: 'spirit:heron', fx: 'oil +4, find "Heron\'s Ford"', ok: 'Stone, stone, stone. The heron\'s patience gets you across dry, and a little richer.' },
    ] },
  { id: 'marshlights', region: 1, title: 'Marsh-Lights',
    text: 'Three small flames hang over the sedge, each a different colour, each beckoning.',
    choices: [
      { label: 'Follow the nearest', fx: 'risk 50: oil +8 / oil -3', ok: 'It leads you to an old lamp-post with oil still in it.', fail: 'The light goes out. You are ankle-deep in something that pulls.' },
      { label: 'Take the one with no reflection', gate: 'dim', fx: 'oil +5, find "True Flame"', ok: 'The true flame lets you cup it. It sits in your lantern and does not flicker.' },
      { label: 'Let the Fox choose for you', gate: 'spirit:fox', fx: 'oil +3, reveal', ok: 'The fox ignores all three and trots off sideways. From its path you can see the whole marsh.' },
    ] },
  { id: 'drownedshrine', region: 1, title: 'The Drowned Shrine',
    text: 'A roof-peak and a stone bowl stand clear of the water. The bowl still holds oil. No one has lit it in years.',
    choices: [
      { label: 'Take what is in the bowl', fx: 'oil +4', ok: 'The oil is old but clean. It burns without smoke.' },
      { label: 'Light it instead', fx: 'oil -2, find "Drowned Shrine", cap +3', ok: 'The bowl catches, and the water around it glows. Your lantern feels roomier for the kindness.' },
      { label: 'Let the Toad go under', gate: 'spirit:toad', fx: 'oil +5', ok: 'The toad is gone a long minute and comes up with the shrine\'s whole store.' },
    ] },
  { id: 'leechwife', region: 1, title: 'The Leech-Gatherer',
    text: 'An old woman stands knee-deep, patient as a post. "Light for luck?" she says, not looking up.',
    choices: [
      { label: 'Give her light', fx: 'oil -2, find "Leech-Wife\'s Luck", weaken', ok: 'She tucks the light into her shawl. "The next one will be slower," she says.' },
      { label: 'Trade for a bottle of marsh-gas', fx: 'oil +3, cap -1', ok: 'The bottle hisses open. Marsh-gas burns blue and hot, and scorches the glass.' },
      { label: 'Ask her the way', fx: 'oil +1, reveal', ok: 'She points with her chin at each path in turn, and tells you what waits on it.' },
    ] },
  { id: 'sunkenroad', region: 1, title: 'The Sunken Road',
    text: 'Cobbles under a hand\'s depth of water: a road older than the marsh. Something bright is wedged between two stones.',
    choices: [
      { label: 'Reach down for it', fx: 'risk 75: oil +4 / oil -3', ok: 'Your fingers close on a sealed flask, cold and full.', fail: 'Something closes on your fingers. You pull free, and pay for it.' },
      { label: 'Keep to the crown of the road', fx: 'oil +2', ok: 'The crown stays dry. A cracked bottle there still holds a little oil.' },
      { label: 'See exactly where to put your hand', gate: 'bright', fx: 'oil +4, find "Sunk Coin"', ok: 'A coin and a corked vial, right where your light says. You take both.' },
    ] },
  { id: 'frogs', region: 1, title: 'Frog Chorus',
    text: 'Ten thousand frogs. Then, all at once, none.',
    choices: [
      { label: 'Stand still until they start again', fx: 'oil +3', ok: 'They start again, all at once. Somewhere in the noise, you have rested.' },
      { label: 'Call into the quiet', fx: 'oil -2, find "The Hush", cap +3', ok: 'Your voice carries a long way over the water. When the frogs return, they sound kinder.' },
      { label: 'Let the Bat find what silenced them', gate: 'spirit:bat', fx: 'oil +2, weaken, find "What Hunts the Frogs"', ok: 'The bat finds it in the reeds and tells you where it sleeps. You will meet it ready.' },
    ] },

  // ---------------- The Hollow Ruins ----------------
  { id: 'lamproom', region: 2, title: 'The Lamp-Room',
    text: 'A round room. Niches line the wall, a dead lamp in each. One niche is empty, and the size of your lantern.',
    choices: [
      { label: 'Drain the dregs from the dead lamps', fx: 'oil +4', ok: 'Each dead lamp gives up a spoonful. Together they make a good measure.' },
      { label: 'Set your lantern in the empty niche', fx: 'oil -2, find "Hall of Lamps", reveal', ok: 'It fits exactly. The room lights, and on its walls the ruins are drawn whole.' },
      { label: 'Light the niche for the one who did not come back', gate: 'ghost', fx: 'oil -2, mercy +1, find "A Lamp for the Lost"', ok: 'The ghost at your shoulder watches the niche catch. The fireflies come closer after that.' },
    ] },
  { id: 'stair', region: 2, title: 'The Stair That Goes Down',
    text: 'Steps descend through the floor of a roofless hall. Warm air rises from them. It smells of oil.',
    choices: [
      { label: 'Go down', fx: 'risk 55: oil +7 / oil -4', ok: 'Halfway down, a cask with its bung half out. You fill up and climb back.', fail: 'The stair ends early. You fall the last steps and spill more than you find.' },
      { label: 'Go down with your eyes already dark', gate: 'dim', fx: 'oil +5, find "Undercroft"', ok: 'Your eyes are ready. There is a cellar, and it is full, and one cask still sloshes.' },
      { label: 'Bound down and back before it notices', gate: 'spirit:hare', fx: 'oil +5', ok: 'Down, a cask, up again. Whatever lives below is still turning round.' },
    ] },
  { id: 'glasssaint', region: 2, title: 'The Glass Saint',
    text: 'One wall still stands, and in it a figure of coloured glass with the face gone.',
    choices: [
      { label: 'Pry out a strip of lead for your wick', fx: 'oil +2, cap +1', ok: 'The lead makes a fine wick-guard. Your lantern sits deeper in its frame.' },
      { label: 'Leave a flame at its feet', fx: 'oil -2, find "Saint\'s Candle", cap +3', ok: 'The flame sits at its feet and the glass warms. You feel lighter for leaving it.' },
      { label: 'Flood the glass with light', gate: 'bright', fx: 'find "Saint of Colours", mercy +1', ok: 'Colours pour across the grass. A few fireflies stay with you after, and they mean it.' },
    ] },
  { id: 'scribe', region: 2, title: "The Scribe's Cell",
    text: 'A desk under a fallen roof. A ledger swollen with damp. The last line stops halfway.',
    choices: [
      { label: 'Read it by lantern', fx: 'oil +1, reveal', ok: 'The ledger is a map of the ruins in a cramped hand. You read the way ahead.' },
      { label: 'Burn it for the warmth', fx: 'oil +4, cap -1', ok: 'Damp paper burns slow and warm. Its soot cakes the inside of your glass.' },
      { label: 'Finish the line in soot', fx: 'oil -2, find "The Last Entry", cap +3', ok: 'You finish the sentence. It was a list of what to carry. You carry a little more.' },
    ] },
  { id: 'chainedgate', region: 2, title: 'The Chained Gate',
    text: 'An iron gate, chained from the inside. Beyond it, a courtyard and a covered well-head.',
    choices: [
      { label: 'Climb it', fx: 'risk 65: oil +6 / oil -3', ok: 'Over and down. The well-head hides a full jar of oil.', fail: 'The gate shakes and rings. You come down wrong, bruised and spilling.' },
      { label: 'Go around', fx: 'oil +1, cap +1', ok: 'The long way passes a forgotten lamp. You take its oil and its spare brass ring.' },
      { label: 'Squeeze between the bars, lean as you are', gate: 'spirit:wolf', fx: 'oil +5, find "Lean Way Through"', ok: 'Hunger has made you narrow. You slip between the bars and find the jar.' },
    ] },
  { id: 'dryshaft', region: 2, title: 'The Dry Shaft',
    text: 'A well with no water. You say a word into it. A voice answers a moment too soon.',
    choices: [
      { label: 'Lower the lantern on its cord', fx: 'risk 45: oil +9 / oil -4', ok: 'The lantern comes up heavier. There was oil pooled at the bottom.', fail: 'The cord jerks. Something below drinks deep before you haul it up.' },
      { label: 'Ask it what is ahead', fx: 'oil -2, find "The Early Echo", weaken', ok: 'It tells you, before you finish asking. Now you know the shape of what waits.' },
      { label: 'Walk on, not quickly', fx: 'oil +1, weaken', ok: 'The voice does not follow. Whatever spoke down there is less sure of you now.' },
    ] },

  // ---------------- The Bare Ridge ----------------
  { id: 'cairn', region: 3, title: 'The Cairn',
    text: 'A pile of stones at the path\'s high point. Every traveller adds one. Something is buried under it.',
    choices: [
      { label: 'Add a stone and catch your breath', fx: 'oil +2', ok: 'You add your stone and sit a while in the cairn\'s lee.' },
      { label: 'Unstack it', fx: 'risk 70: oil +5 / oil -3', ok: 'Under the stones, a traveller\'s flask, still sealed.', fail: 'The cairn slides. A stone takes your shin, and your lantern takes a knock.' },
      { label: 'Leave a light on top', fx: 'oil -2, find "Cairn-Light", cap +3', ok: 'Your light on the cairn can be seen for miles. You stand taller for it.' },
    ] },
  { id: 'windharp', region: 3, title: 'The Wind-Harp',
    text: 'Someone strung wire between two dead trees. The gale plays it, badly.',
    choices: [
      { label: 'Sit in its lee and listen', fx: 'oil +3', ok: 'In its lee the wind is only music. You rest and trim your wick.' },
      { label: 'Tune it', fx: 'oil -2, find "Wind-Harp", reveal', ok: 'Tuned, the harp plays the ridge itself: every path, every hollow, note by note.' },
      { label: 'Let the Owl listen', gate: 'spirit:owl', fx: 'weaken, find "The Low Note"', ok: 'The low note is a warning. The owl tells you what it warns of, and where.' },
    ] },
  { id: 'goattrack', region: 3, title: 'Goat-Track',
    text: 'The path narrows to a ledge. Far below are the marsh lights you left hours ago.',
    choices: [
      { label: 'Edge across, lantern high', fx: 'oil +2, cap -1', ok: 'Slow and careful. The rock scrapes your lantern frame, but someone left oil on the far ledge.' },
      { label: 'Run it', fx: 'risk 60: oil +7 / oil -4', ok: 'You run it clean, and at the end find a cached flask.', fail: 'Gravel slides. You make it, but your lantern swings and spills.' },
      { label: 'Feel along the wall', gate: 'dim', fx: 'oil +4, find "Ledge-Cache"', ok: 'Your hand finds the niche before your eyes would have. The flask in it is full.' },
    ] },
  { id: 'beacon', region: 3, title: 'The Signal Fire',
    text: 'A beacon-basket on a pole, laid ready, never lit.',
    choices: [
      { label: 'Take the kindling oil', fx: 'oil +4, cap -1', ok: 'The kindling is soaked in good oil. Wringing it out, you bend the lantern frame.' },
      { label: 'Light it', fx: 'oil -3, find "The Answered Beacon", reveal, weaken', ok: 'The beacon roars up. Far off, another answers. You see the whole ridge, and so do they.' },
      { label: 'Let the Spider climb for the soaked kindling', gate: 'spirit:spider', fx: 'oil +6', ok: 'Thread by thread it hauls the kindling down. Not a drop is spilled.' },
    ] },
  { id: 'skyplatform', region: 3, title: 'The Sky Platform',
    text: 'A wooden platform on four poles, open to the stars. A small lamp burns on it, tended by nobody.',
    choices: [
      { label: 'Leave an offering beside it', fx: 'oil -2, find "Sky-Lamp", cap +3', ok: 'You set a little oil beside the lamp. It burns brighter, and so, somehow, do you.' },
      { label: 'Take the lamp', fx: 'risk 65: oil +6 / oil -3', ok: 'You climb, take the lamp, and pour its oil into yours.', fail: 'The ladder cracks. You fall, and the lamp stays where it is.' },
      { label: 'Sit beneath it a while', fx: 'oil +2', ok: 'Under the stars and the small lamp, the wind drops for a while.' },
    ] },
  { id: 'struck', region: 3, title: 'The Struck Tree',
    text: 'Split to the root by lightning, days ago. The heart of it is still smouldering.',
    choices: [
      { label: 'Feed your lantern from the heartwood', fx: 'oil +3', ok: 'The heartwood weeps hot resin. You feed it to the flame.' },
      { label: 'Carve out a coal to carry', fx: 'oil -2, find "Storm-Coal", weaken', ok: 'You carry the coal in a tin. The dark keeps its distance from it.' },
      { label: 'Wake the last of the fire', gate: 'bright', fx: 'oil +5', ok: 'Your light finds the last fire in the trunk, and it leaps up to meet you.' },
    ] },

  // ---------------- The Paling ----------------
  { id: 'whitedeer', region: 4, title: 'The White Deer',
    text: 'A deer the colour of the birches watches you from between them. It takes two steps and looks back.',
    choices: [
      { label: 'Follow it', fx: 'risk 50: oil +8, find "The Deer\'s Hollow" / oil -3', ok: 'It leads you to a hollow where someone left a full flask.', fail: 'It leads you into briars and vanishes. You spill oil getting out.' },
      { label: 'Stand still until it goes', fx: 'oil +3', ok: 'It goes. Where it stood the frost has melted, and a little warmth is left.' },
      { label: 'Let the Stag go first', gate: 'spirit:stag', fx: 'oil +5, find "The White Hind"', ok: 'It bows. Behind it, a lamp has been left lit for you.' },
    ] },
  { id: 'birchfaces', region: 4, title: 'Birch Faces',
    text: 'The eyes in the birch bark all look the same way: behind you.',
    choices: [
      { label: "Don't turn. Walk", fx: 'oil +3', ok: 'You do not turn. Whatever it is keeps behind you, and then it does not.' },
      { label: 'Turn with the lantern raised', fx: 'oil -2, find "What Follows", weaken', ok: 'Your light catches something low and close. It flinches, and drops back.' },
      { label: 'Turn in the dark', gate: 'dim', fx: 'oil +4, find "Follower\'s Glow"', ok: 'It is only light, cold and green, and it is yours. You gather it in.' },
    ] },
  { id: 'otherwanderer', region: 4, title: 'The Other Wanderer',
    text: 'A figure with a lantern like yours, walking the other way. Back into the night.',
    choices: [
      { label: 'Share your oil', fx: 'oil -3, find "The One Who Turned Back", cap +5', ok: 'They take your oil and give you their lantern-ring. "You\'ll need the room," they say.' },
      { label: 'Ask what is ahead', fx: 'oil +1, reveal', ok: 'They tell you all of it, every path and every shade, and turn away.' },
      { label: 'Ask them for a little oil', gate: 'low', fx: 'oil +5', ok: 'They see how low your flame is and pour without a word.' },
    ] },
  { id: 'birdsong', region: 4, title: 'First Birdsong',
    text: 'One bird, somewhere ahead, trying a note. It is still full dark.',
    choices: [
      { label: 'Stop and listen', fx: 'oil +3', ok: 'The note comes again. You stand still until morning feels real.' },
      { label: 'Whistle back', fx: 'oil -2, find "Dawn Chorus", cap +3', ok: 'It answers. Then another. You walk on with more room in your chest.' },
      { label: 'Run toward it', fx: 'risk 75: oil +5 / oil -3', ok: 'Under its tree, an abandoned lantern, still half full.', fail: 'You run straight into a ditch, and the lantern pays.' },
    ] },
  { id: 'waysidelamp', region: 4, title: 'The Last Wayside Lamp',
    text: 'A lamp on a post, burning low. A board beneath it: TAKE WHAT YOU NEED. LEAVE WHAT YOU CAN.',
    choices: [
      { label: 'Take', fx: 'oil +4', ok: 'You take what you need. The lamp burns on, lower.' },
      { label: 'Leave', fx: 'oil -3, find "Kept Faith", weaken, weaken', ok: 'You fill the lamp from your own. It burns high and steady behind you all the way.' },
      { label: 'Take a little, leave a little, and mean both', gate: 'spirit:otter', fx: 'oil +2, find "Fair Trade"', ok: 'The otter approves. The lamp burns on, and so do you.' },
    ] },
  { id: 'frostmeadow', region: 4, title: 'Frost-Meadow',
    text: 'Grass stiff with rime. Every blade holds a star. Your steps are the only marks.',
    choices: [
      { label: 'Cross straight', fx: 'oil +2', ok: 'Straight across. Halfway, a rimed bottle with a little oil in it.' },
      { label: 'Search for the glint under the frost', fx: 'risk 55: oil +7 / oil -3', ok: 'Under the frost, a dropped flask, frozen but full.', fail: 'You kneel too long. The cold gets into the lantern and the flame shrinks.' },
      { label: 'Cross without your lantern', gate: 'dim', fx: 'oil +4, find "Rime-Light"', ok: 'Every blade lights. You fill your lantern with the meadow\'s starlight.' },
    ] },

  // ---------------- Anywhere ----------------
  { id: 'sleepingspirit', region: 'any', title: 'The Sleeping Spirit',
    text: 'A small spirit is curled asleep in a hollow, its glow rising and falling with its breath.',
    choices: [
      { label: 'Tiptoe past', fx: 'oil +2', ok: 'Its glow brushes your lantern as you pass and leaves a little behind.' },
      { label: 'Leave a drop of oil beside it', fx: 'oil -2, find "Courtesy", offer', ok: 'It wakes, sniffs the oil, and looks at you as if deciding something.' },
      { label: 'Take a pinch of its glow', fx: 'risk 60: oil +6 / oil -4', ok: 'It sighs and sleeps on. The pinch of glow burns warm in your lantern.', fail: 'It wakes, nips you, and is gone. Your lantern dims as if slapped.' },
    ] },
  { id: 'signpost', region: 'any', title: 'The Signpost',
    text: 'Four arms. Three are blank. The fourth says only: NOT THIS WAY.',
    choices: [
      { label: 'Obey it', fx: 'oil +1', ok: 'You go the other way. A little on, someone has left oil in a dish.' },
      { label: 'Disobey it', fx: 'risk 50: oil +7 / oil -4', ok: 'This way has a dropped flask on it. So much for signs.', fail: 'This way has a shade\'s leavings on it. You should have listened.' },
      { label: 'Read what was scraped off', gate: 'bright', fx: 'oil +1, reveal, find "Three Blank Arms"', ok: 'Under strong light the scratches show every path ahead, carved by someone who knew.' },
    ] },
  { id: 'fireflycourt', region: 'any', title: 'Firefly Court',
    text: 'Fireflies wheel in a slow ring, as if around a throne.',
    choices: [
      { label: 'Watch from the edge', fx: 'oil +2', ok: 'You watch until the ring loosens. A few stay with your lantern.' },
      { label: 'Step into the ring and bow', fx: 'oil -2, find "Firefly Court", weaken', ok: 'You bow. The court bows back. The dark ahead seems smaller.' },
      { label: 'Stand in the dark and wait', gate: 'dim', fx: 'oil +4', ok: 'They settle on your hat and shoulders, and lend you their light a while.' },
    ] },
  { id: 'coldcamp', region: 'any', title: 'The Cold Camp',
    text: 'A bedroll, a dead fire, a lantern on its side. Whoever it was left in a hurry, or did not leave.',
    choices: [
      { label: "Salvage the lantern's oil", fx: 'oil +4, cap -1', ok: 'The lantern on its side still holds oil. You take it, and cut your glass on its broken one.' },
      { label: 'Bury what is left and say a word', fx: 'oil -2, find "A Wanderer\'s Rest", cap +3', ok: 'You bury what is left and say a word for whoever they were.', okLegacy: 'You bury what is left, and say a name you know: {lost}.' },
      { label: 'Let the Crow go through the pack', gate: 'spirit:crow', fx: 'oil +1, find "A Stranger\'s Keepsake"', ok: 'The crow brings back a brass button and will not give it up. It pays you in oil.' },
    ] },
  { id: 'tollshade', region: 'any', title: 'The Toll-Shade',
    text: 'A shade sits at a small table across the path, hand out, almost polite.',
    choices: [
      { label: 'Pay', fx: 'oil -3, find "Paid Passage"', ok: 'You pay. It bows, almost apologetic, and lets you by.' },
      { label: 'Refuse', fx: 'standoff', ok: 'It stands. The table falls over. It was never really polite.' },
      { label: 'Go by on the far side of your own shadow', gate: 'dim', fx: 'risk 70: oil +5 / oil -4', ok: 'It never sees you, and you pick up the purse of oil it dropped.', fail: 'It sees you anyway, and takes its toll by force.' },
    ] },
  { id: 'mirrorpool', region: 'any', title: 'Mirror Pool',
    text: 'Still water. Your reflection carries a brighter lantern than you do.',
    choices: [
      { label: 'Reach in for it', fx: 'risk 40: oil +10 / oil -3', ok: 'Your hand comes out holding light, warm and real.', fail: 'The water is colder than water should be. Your flame shrinks to match.' },
      { label: 'Hold your lantern out to the reflection', fx: 'oil -2, find "The Brighter One", cap +3', ok: 'Your reflection takes the light, smiles, and gives you back more room to burn.' },
      { label: 'Look away first', fx: 'oil +2', ok: 'You look away first. It is only polite. The pool leaves a little oil on the stones.' },
    ] },
];

function parseList(s) {
  const out = [];
  for (let part of s.split(',').map((x) => x.trim()).filter(Boolean)) {
    let m;
    if ((m = part.match(/^oil ([+-]\d+)$/))) out.push({ k: 'oil', n: +m[1] });
    else if ((m = part.match(/^cap ([+-]\d+)$/))) out.push({ k: 'cap', n: +m[1] });
    else if ((m = part.match(/^mercy \+(\d+)$/))) out.push({ k: 'mercy', n: +m[1] });
    else if ((m = part.match(/^find "(.+)"$/))) out.push({ k: 'find', label: m[1] });
    else if (part === 'reveal' || part === 'weaken' || part === 'offer' || part === 'standoff') out.push({ k: part });
    else throw new Error('Unknown tale effect: ' + part);
  }
  return out;
}

export function parseFx(fx) {
  const m = fx.match(/^risk (\d+): (.+) \/ (.+)$/);
  if (m) return [{ k: 'risk', p: +m[1], win: parseList(m[2]), lose: parseList(m[3]) }];
  // a risk may also follow other effects, but no tale does that; keep the grammar strict
  return parseList(fx);
}

export const TALES = RAW.map((t) => ({
  ...t,
  choices: t.choices.map((c) => ({ ...c, gate: c.gate || null, effects: parseFx(c.fx) })),
}));
export const TALE = Object.fromEntries(TALES.map((t) => [t.id, t]));

// Fixed oil paid up front (negative oil outside a risk), before Otter.
export function choiceCost(choice) {
  return choice.effects.filter((e) => e.k === 'oil' && e.n < 0).reduce((a, e) => a - e.n, 0);
}
