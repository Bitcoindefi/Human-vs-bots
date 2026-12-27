/**
 * Every word the player reads, in the two languages of the game. Pure: node
 * tests cover it, and in node it always speaks English.
 *
 *   t('order.goto')                      -> 'Go to' | 'Ir hasta'
 *   t('log.left5', { limit: 60 })        -> the {limit} of the line is filled in
 *   t('turns', { n: 3 })                 -> with an n, 'one|many' picks its form
 *
 * A line is ['English', 'Castellano']. Both always have the same {holes}
 * (textos.test.mjs), and the Spanish one counts days where the English one
 * counts turns. Lines talk about the world ("Too close to another city"),
 * never about the program, and an order has one name everywhere: on its button,
 * in the news and in the event log.
 *
 * Each part of the game adds to its own block below, in both languages.
 */

import { safeStorage, SETTINGS_KEYS } from './settings.js';

export const LANGUAGES = Object.freeze(['en', 'es']);

// ---- Block C: the screens, the cards, the news and every line there was -------

const C = {
  // Counting.
  'turns': ['{n} turn|{n} turns', '{n} día|{n} días'],
  'turn.next': ['next turn', 'mañana'],
  'steps': ['{n} step|{n} steps', '{n} paso|{n} pasos'],
  'steps.none': ['no steps left', 'ya caminó'],
  'and': ['{a} and {b}', '{a} y {b}'],
  'or': ['{a} or {b}', '{a} o {b}'],
  'num.0': ['No', 'Ninguno'],
  'num.1': ['One', 'Uno'],
  'num.2': ['Two', 'Dos'],
  'num.3': ['Three', 'Tres'],
  'num.4': ['Four', 'Cuatro'],
  'num.5': ['Five', 'Cinco'],
  'num.6': ['Six', 'Seis'],
  'num.7': ['Seven', 'Siete'],
  'num.8': ['Eight', 'Ocho'],
  'num.9': ['Nine', 'Nueve'],
  'num.10': ['Ten', 'Diez'],
  'num.11': ['Eleven', 'Once'],
  'num.12': ['Twelve', 'Doce'],

  // What there is: units, buildings, the Beacon. '.a' has its article, for the
  // middle of a sentence; '.f' and '.m' when it is somebody with a face.
  'thing.warrior': ['Warrior', 'Guerrero'],
  'thing.warrior.a': ['a Warrior', 'un guerrero'],
  'thing.car': ['Car', 'Auto'],
  'thing.car.a': ['a Car', 'un auto'],
  'thing.tank': ['Tank', 'Tanque'],
  'thing.tank.a': ['a Tank', 'un tanque'],
  'thing.settler': ['Pioneer', 'Pionera'],
  'thing.settler.a': ['a Pioneer', 'una pionera'],
  'thing.settler.f': ['Pioneer', 'Pionera'],
  'thing.settler.m': ['Pioneer', 'Pionero'],
  'thing.seeder': ['Seeder', 'Sembradora'],
  'thing.seeder.a': ['a Seeder', 'una sembradora'],
  'thing.worker': ['Worker', 'Obrero'],
  'thing.worker.a': ['a Worker', 'un obrero'],
  'thing.worker.f': ['Worker', 'Obrera'],
  'thing.worker.m': ['Worker', 'Obrero'],
  'thing.robot': ['Robot', 'Robot'],
  'thing.robot.a': ['a Robot', 'un robot'],
  'thing.robot_mk2': ['Robot Mk2', 'Robot Mk2'],
  'thing.robot_mk2.a': ['a Robot Mk2', 'un robot Mk2'],
  'thing.sentinel': ['Sentinel', 'Centinela'],
  'thing.sentinel.a': ['a Sentinel', 'un centinela'],
  'thing.granary': ['Grain Store', 'Granero'],
  'thing.granary.a': ['a Grain Store', 'un granero'],
  'thing.walls': ['Ramparts', 'Muralla'],
  'thing.walls.a': ['Ramparts', 'una muralla'],
  'thing.library': ['Archive', 'Archivo'],
  'thing.library.a': ['an Archive', 'un archivo'],
  'thing.market': ['Exchange', 'Feria'],
  'thing.market.a': ['an Exchange', 'una feria'],
  'thing.workshop': ['Workshop', 'Taller'],
  'thing.workshop.a': ['a Workshop', 'un taller'],
  'thing.datahall': ['Datahall', 'Cómputos'],
  'thing.datahall.a': ['a Datahall', 'una sala de cómputos'],
  'thing.beacon': ['Beacon', 'Faro'],
  'thing.beacon.a': ['a Beacon', 'un Faro'],
  'thing.farm': ['Farm', 'Chacra'],
  'thing.farm.a': ['a farm', 'una chacra'],
  'thing.mine': ['Mine', 'Mina'],
  'thing.mine.a': ['a mine', 'una mina'],
  'thing.road': ['Road', 'Camino'],
  'thing.road.a': ['a road', 'un camino'],
  'thing.raider': ['Raider', 'Saqueador'],
  'thing.camp': ['Raider camp', 'Campamento de saqueadores'],

  // What grows and lies on the land.
  'good.iron': ['Iron', 'Hierro'],
  'good.horses': ['Horses', 'Caballos'],
  'good.gems': ['Gems', 'Gemas'],
  'good.spices': ['Spices', 'Especias'],
  'gives.food': ['+{n} food', '+{n} de comida'],
  'gives.prod': ['+{n} production', '+{n} de oficio'],
  'gives.sci': ['+{n} science', '+{n} de saber'],
  'gives.road': ['roads join for fast moves', 'los caminos unidos acortan el viaje'],

  // Places have a name in each language. A second one called the same keeps
  // its number (cityName).
  'city.Haven': ['Haven', 'Puerto Alba'],
  'city.Brightwater': ['Brightwater', 'Aguaclara'],
  'city.Kestrel Point': ['Kestrel Point', 'Punta Halcón'],
  'city.Emberfield': ['Emberfield', 'Las Brasas'],
  'city.Lowmarsh': ['Lowmarsh', 'Bajo Hondo'],
  'city.Copperhill': ['Copperhill', 'Cerro Cobre'],
  'city.Sunreach': ['Sunreach', 'La Solana'],
  'city.Mossgate': ['Mossgate', 'Puerta Verde'],
  'city.Larkspur': ['Larkspur', 'La Espuela'],
  'city.Tidewell': ['Tidewell', 'Bajamar'],
  'city.Quietwater': ['Quietwater', 'Agua Mansa'],
  'city.Lanternhill': ['Lanternhill', 'Loma del Farol'],
  'city.Fernhollow': ['Fernhollow', 'Los Helechos'],
  'city.Oxbow': ['Oxbow', 'El Meandro'],
  'city.Longfurrow': ['Longfurrow', 'Surco Largo'],
  'city.Gull Rock': ['Gull Rock', 'Piedra Gaviota'],
  'city.Thistledown': ['Thistledown', 'Los Cardos'],
  'city.Windrow': ['Windrow', 'Paso del Viento'],
  'city.Cinderbrook': ['Cinderbrook', 'Arroyo Ceniza'],
  'city.Saltmarket': ['Saltmarket', 'Las Salinas'],
  'city.Node Prime': ['Node Prime', 'Nodo Uno'],
  'city.Relay Seven': ['Relay Seven', 'Relé Siete'],
  'city.Kernel': ['Kernel', 'Núcleo'],
  'city.Vector Bay': ['Vector Bay', 'Bahía Vector'],
  'city.Cache Hollow': ['Cache Hollow', 'Pozo Caché'],
  'city.Daemon Ridge': ['Daemon Ridge', 'Filo Demonio'],
  'city.Socket': ['Socket', 'Zócalo'],
  'city.Array Nine': ['Array Nine', 'Matriz Nueve'],
  'city.Loopback': ['Loopback', 'Bucle'],
  'city.Checksum': ['Checksum', 'Control'],
  'city.Gate Four': ['Gate Four', 'Compuerta Cuatro'],
  'city.Patch Harbor': ['Patch Harbor', 'Puerto Parche'],
  'city.Null Point': ['Null Point', 'Punta Nula'],
  'city.Cron Hill': ['Cron Hill', 'Loma Cron'],
  'city.Stack Yard': ['Stack Yard', 'Patio Pila'],
  'city.Bitfall': ['Bitfall', 'Salto de Bit'],

  // What can be studied.
  'era.frontier': ['Frontier', 'Frontera'],
  'era.foundry': ['Foundry', 'Fragua'],
  'era.circuit': ['Circuit', 'Circuito'],
  'era.orbital': ['Orbital', 'Órbita'],
  'tech.stoneshaping': ['Stoneshaping', 'Cantería'],
  'tech.stoneshaping.why': ['Fitted stone and packed earth. Cities can raise Ramparts.', 'Piedra sobre piedra y tierra apisonada. Las ciudades levantan muralla.'],
  'tech.seed_saving': ['Seed Saving', 'Guardar semilla'],
  'tech.seed_saving.why': ['Keep the best of each harvest for the lean months. Unlocks the Grain Store.', 'Lo mejor de cada cosecha, para cuando no haya. Abre el granero.'],
  'tech.tally_marks': ['Tally Marks', 'Muescas'],
  'tech.tally_marks.why': ['Notches on bone turn into records. Unlocks the Archive.', 'Rayitas en un hueso, y de golpe hay memoria. Abre el archivo.'],
  'tech.smeltery': ['Smeltery', 'Fundición'],
  'tech.smeltery.why': ['Hot metal, poured true. Humans build the Car, Bots forge the Robot Mk2, and Workers can dig Mines.', 'Metal caliente, bien colado. Tu gente arma el auto, los bots el robot Mk2, y los obreros abren minas.'],
  'tech.ledgerkeeping': ['Ledgerkeeping', 'Cuentas claras'],
  'tech.ledgerkeeping.why': ['Who owes what, written down. Unlocks the Exchange.', 'Quién le debe a quién, por escrito. Abre la feria.'],
  'tech.surveying': ['Surveying', 'Agrimensura'],
  'tech.surveying.why': ['Stakes, chains and level lines. Cities train Workers, who lay roads and improve the land.', 'Estacas, cadena y nivel. Las ciudades forman obreros, que abren caminos y trabajan la tierra.'],
  'tech.lenscraft': ['Lenscraft', 'Lentes'],
  'tech.lenscraft.why': ['Ground glass on every tower. Units and cities see one hex farther.', 'Vidrio pulido en cada torre. Todos ven una casilla más lejos.'],
  'tech.dynamos': ['Dynamos', 'Dínamos'],
  'tech.dynamos.why': ['Spinning coils drive the belts. The Workshop adds 2 production.', 'Bobinas que giran y correas que tiran. El taller suma 2 de oficio.'],
  'tech.automata': ['Automata', 'Autómatas'],
  'tech.automata.why': ['Machines that steer themselves. Humans build the Tank, Bots the Sentinel.', 'Máquinas que manejan solas. Tu gente arma el tanque; los bots, el centinela.'],
  'tech.relay_networks': ['Relay Networks', 'Red de antenas'],
  'tech.relay_networks.why': ['Towers pass messages hill to hill. The Datahall adds 3 science.', 'Las torres se pasan el mensaje de loma en loma. La sala de cómputos suma 3 de saber.'],
  'tech.thrust_theory': ['Thrust Theory', 'Teoría del empuje'],
  'tech.thrust_theory.why': ['The math of lifting a payload off the ground. Needed for Deep Signal.', 'La cuenta para despegar algo del suelo. Hace falta para la Señal profunda.'],
  'tech.deep_signal': ['Deep Signal', 'Señal profunda'],
  'tech.deep_signal.why': ['A message strong enough to leave the world. Unlocks the Beacon.', 'Un mensaje con fuerza para irse del mundo. Abre el Faro.'],

  // The two sides and who plays them.
  'side.human': ['Humans', 'Tu gente'],
  'side.bot': ['Bots', 'Los bots'],
  'side.neighbour': ['The neighbour', 'El vecino'],
  'side.a': ['AI A', 'IA A'],
  'side.b': ['Opponent AI', 'IA rival'],
  'side.llm.a': ['LLM A', 'LLM A'],
  'side.llm.b': ['Opponent LLM', 'LLM rival'],
  'rival.balanced': ['Ballast', 'Balanza'],
  'rival.balanced.line': ['A bit of everything, and never in a hurry.', 'De todo un poco, y sin apuro.'],
  'rival.balanced.style': ['balanced', 'pareja'],
  'rival.aggressive': ['Ram', 'Ariete'],
  'rival.aggressive.line': ['Comes straight at you and waits for nobody.', 'Viene derecho y no espera a nadie.'],
  'rival.aggressive.style': ['aggressive', 'agresivo'],
  'rival.defensive': ['Deadbolt', 'Cerrojo'],
  'rival.defensive.line': ['Shuts the door, studies and lets you come.', 'Cierra la puerta, estudia y te deja venir.'],
  'rival.defensive.style': ['defensive', 'defensivo'],
  'rival.swarm': ['Swarm', 'Enjambre'],
  'rival.swarm.line': ['Many cities, many hands, on every side at once.', 'Muchas ciudades, muchas manos, por todos lados.'],
  'rival.swarm.style': ['swarm', 'expansivo'],
  'ai.builtin': ['Built-in AI', 'IA de la casa'],
  'ai.mcp': ['MCP tool', 'Herramienta MCP'],
  'ai.mcp.named': ['MCP tool {name}', 'Herramienta MCP {name}'],
  'ai.model': ['Language model', 'Modelo de lenguaje'],
  'ai.silent': ['{ai} ({name} did not answer)', '{ai} ({name} no contestó)'],
  'mode.play': ['Human vs {ai}', 'Vos contra {ai}'],
  'mode.watch': ['{ai} vs {ai}', '{ai} contra {ai}'],
  'ai.short': ['AI', 'IA'],

  // The people: who each one is, for whoever is choosing.
  'person.alba': ['Alba', 'Alba'],
  'person.alba.line': ['Up early, back with news.', 'Madruga y trae noticias.'],
  'person.bruno': ['Bruno', 'Bruno'],
  'person.bruno.line': ['If it creaks, it can be fixed.', 'Si cruje, tiene arreglo.'],
  'person.ines': ['Inés', 'Inés'],
  'person.ines.line': ['Measures twice. Digs once.', 'Mide dos veces y cava una.'],
  'person.tomas': ['Tomás', 'Tomás'],
  'person.tomas.line': ['Has seen worse. Says so.', 'Ya vio cosas peores.'],

  // ---- The unit card ----
  'order.goto': ['Go to', 'Ir hasta'],
  'order.explore': ['Explore', 'Explorar'],
  'order.halt': ['Stop', 'Frenar'],
  'order.found': ['Found city', 'Fundar'],
  'order.conquer': ['Claim', 'Plantar bandera'],
  'order.besiege': ['Besiege', 'Sitiar'],
  'order.attack': ['Attack', 'Atacar'],
  'order.wait': ['Rest', 'Acampar'],
  'order.next': ['Next unit', 'El que sigue'],
  'order.close': ['Close', 'Cerrar'],
  'order.cancel': ['Cancel', 'Dejar'],
  'order.more': ['More', 'Más'],
  'order.more.why': ['The other orders', 'Las otras órdenes'],
  'order.key': ['Key: {key}', 'Tecla: {key}'],
  'order.goto.why': ['Pick a place, as far as you like: it walks there turn after turn.', 'Elegí un lugar, tan lejos como quieras: va solo, día tras día.'],
  'order.goto.on': ['Tap the place, or press again to leave it.', 'Tocá el lugar, o apretá de nuevo para dejarlo.'],
  'order.halt.explore': ['Stop exploring.', 'Dejar de explorar.'],
  'order.halt.go': ['Leave the trip here.', 'Cortar el viaje acá.'],
  'order.explore.why': ['Walk to what nobody has seen yet, turn after turn.', 'Va hacia lo que nadie vio todavía, día tras día.'],
  'order.explore.done': ['There is nothing new left to see.', 'Ya no queda nada nuevo que ver.'],
  'order.besiege.why': ['Wear {city} down. It costs {blow} life and ends the turn of this unit.', 'Desgasta a {city}. Cuesta {blow} de vida y se le va el día.'],
  'order.besiege.detail': ['{left} of {max} left, -{blow} life', 'quedan {left} de {max}, -{blow} de vida'],
  'order.conquer.why': ['Make the land next to this unit yours.', 'La tierra de al lado pasa a ser tuya.'],
  'order.conquer.no': ['No loose land next to this unit.', 'Al lado no queda tierra suelta.'],
  'order.wait.why': ['Stay put this turn. With every move left it digs in (+25% defence) and heals.', 'Se queda. Si no caminó, se atrinchera (+25% de defensa) y se cura.'],
  'hint.wait': ['Wait for your turn to give orders.', 'Esperá a que te toque.'],
  'hint.goto': ['Tap the place to go. You can move the map first.', 'Tocá adonde va. Antes podés mover el mapa.'],
  'hint.goto.short': ['Tap the place to go.', 'Tocá adonde va.'],
  'hint.later': ['Leave it for later', 'Dejarlo para después'],
  'hint.working': ['Building {what}: {turns} left.', 'Haciendo {what}: {turns} más.'],
  'hint.working.go': ['Building {what}: {turns} left. Moving away stops the work.', 'Haciendo {what}: {turns} más. Si se va, la obra para.'],
  'hint.behind': ['Waiting for your own people to clear the way. It walks on by itself.', 'Espera que los tuyos le abran paso. Después sigue solo.'],
  'hint.exploring': ['Exploring: it goes on every time you end the turn.', 'Explorando: sigue cada vez que cerrás el día.'],
  'hint.going': ['On its way: {turns} to go. It walks on when you end the turn.', 'En camino: {turns} más. Sigue cuando cerrás el día.'],
  'hint.done': ['Done for this turn. Tap a place to send it there next turn.', 'Por hoy ya está. Tocá un lugar y sale mañana.'],
  'hint.done.others': ['Done for this turn. {n} unit can still act.|Done for this turn. {n} units can still act.', 'Por hoy ya está. Queda {n} con ganas.|Por hoy ya está. Quedan {n} con ganas.'],
  'hint.claim': ['Tap a hex with a gold outline to claim it.', 'Tocá una casilla con borde ocre y es tuya.'],
  'hint.siege': ['{city} holds out for {n} more blow. Each one costs {blow} life.|{city} holds out for {n} more blows. Each one costs {blow} life.', '{city} aguanta {n} golpe más. Cada uno cuesta {blow} de vida.|{city} aguanta {n} golpes más. Cada uno cuesta {blow} de vida.'],
  'hint.worker': ['{what} here: {gives}. Or tap a place to go.', '{what} acá: {gives}. O tocá adonde va.'],
  'hint.worker.no': ['{why} Tap a place to go.', '{why} Tocá adonde va.'],
  'hint.nothing': ['Nothing to build here.', 'Acá no hay nada que hacer.'],
  'hint.settler': ['Found a city here, or tap a place to go.', 'Fundá acá, o tocá adonde va.'],
  'hint.settler.no': ['Tap a place to go. {why}', 'Tocá adonde va. {why}'],
  'hint.fighter': ['Tap a place to go, near or far, or a red ring to attack.', 'Tocá adonde va, cerca o lejos, o un anillo rojo para atacar.'],
  'hint.first': ['Tap a place to go, near or far.', 'Tocá adonde va, cerca o lejos.'],
  // How somebody is. The Spanish ones agree with who says it.
  'state.unhurt.f': ['unhurt', 'entera'],
  'state.unhurt.m': ['unhurt', 'entero'],
  'state.scratched.f': ['scratched', 'con rasguños'],
  'state.scratched.m': ['scratched', 'con rasguños'],
  'state.hurt.f': ['hurt', 'herida'],
  'state.hurt.m': ['hurt', 'herido'],
  'state.bad.f': ['badly hurt', 'malherida'],
  'state.bad.m': ['badly hurt', 'malherido'],
  'state.dug.f': ['dug in', 'atrincherada'],
  'state.dug.m': ['dug in', 'atrincherado'],
  'state.level': ['level {n}', 'nivel {n}'],
  'state.life': ['{hp} of {max}', '{hp} de {max}'],

  // Fights.
  'way.0': ['right', 'derecha'],
  'way.1': ['lower right', 'abajo a la derecha'],
  'way.2': ['below', 'abajo'],
  'way.3': ['lower left', 'abajo a la izquierda'],
  'way.4': ['left', 'izquierda'],
  'way.5': ['upper left', 'arriba a la izquierda'],
  'way.6': ['above', 'arriba'],
  'way.7': ['upper right', 'arriba a la derecha'],
  'way.here': ['here', 'acá'],
  'way.upper': ['{way}, upper one', '{way}, el de arriba'],
  'way.lower': ['{way}, lower one', '{way}, el de abajo'],
  'fight.line': ['{way}: deal {deal}, {back}', '{way}: das {deal}, {back}'],
  'fight.falls': ['and it falls', 'y cae'],
  'fight.take': ['take {n}', 'recibís {n}'],
  'fight.nothing': ['take nothing', 'no recibís nada'],
  'fight.attack': ['Attack {foe}: deals {deal}, {back}', 'Atacar: {foe}. Saca {deal}, {back}'],
  'fight.kills': ['destroys it', 'y cae'],
  'fight.counter': ['counter {n}', 'le devuelven {n}'],
  'fight.none': ['no counter', 'no le devuelven nada'],
  'mod.Open ground': ['open ground', 'terreno abierto'],
  'mod.Forest cover': ['forest cover', 'monte'],
  'mod.Hill defense': ['hill', 'loma'],
  'mod.Water exposure': ['water', 'agua'],
  'mod.Desert exposure': ['desert', 'desierto'],
  'mod.Type advantage': ['good match', 'le lleva ventaja'],
  'mod.Defender type advantage': ['bad match', 'la ventaja es del otro'],
  'mod.River crossing': ['crossing a river', 'cruza un río'],
  'mod.Flanking': ['on both sides', 'por dos lados'],
  'mod.Defender support': ['it has company', 'tiene compañía'],
  'mod.Camp': ['camp', 'campamento'],
  'mod.City': ['city', 'ciudad'],
  'mod.Ramparts': ['ramparts', 'muralla'],
  'mod.Fortified': ['dug in', 'atrincherado'],

  // Why not, in the few words that fit a button.
  'short.too-close-to-city': ['too near a city', 'muy cerca de otra'],
  'short.enemy-territory': ['this land is theirs', 'es tierra ajena'],
  'short.explored': ['nothing new left', 'nada nuevo'],
  'short.water': ['nothing but water', 'es pura agua'],
  'short.off-map': ['nothing out there', 'ahí no hay nada'],
  'short.already-built': ['there is one already', 'ya hay una'],
  'short.city-tile': ['the city stands here', 'acá está la ciudad'],
  'short.needs-tech': ['nobody knows how yet', 'nadie sabe todavía'],
  'short.not-a-worker': ['it takes a worker', 'hace falta un obrero'],
  'short.settler-needs-pop-2': ['it takes two people', 'hacen falta dos'],
  'short.already-queued': ['already on the list', 'ya está anotado'],
  'short.beacon-taken': ['one is enough', 'con uno alcanza'],
  'short.farm': ['it takes flat land', 'pide tierra llana'],
  'short.mine': ['it takes a hill', 'pide una loma'],
  'short.ground': ['not on this ground', 'en este suelo no'],
  'short.conquer': ['no loose land near', 'no hay tierra suelta'],
  'short.no': ['not here', 'acá no'],
  // Why not, said in full: game.js and input.js.
  'why.queue.settler-needs-pop-2': ['A Pioneer needs a city of two or more: one leaves with it.', 'Para una pionera hacen falta dos en la ciudad: una se va.'],
  'why.queue.already-built': ['That already stands in this city.', 'En esta ciudad ya está.'],
  'why.queue.already-queued': ['That is already on the list.', 'Eso ya está anotado.'],
  'why.queue.beacon-taken': ['One Beacon is enough, and yours is under way.', 'Con un Faro alcanza, y el tuyo ya está en marcha.'],
  'why.queue.unknown-item': ['Nobody knows how to build that.', 'Eso no lo sabe hacer nadie.'],
  'why.queue.no': ['That cannot be built now.', 'Eso ahora no se puede.'],
  'why.found.water': ['Nobody founds a city on water.', 'Sobre el agua no se funda.'],
  'why.found.too-close-to-city': ['Too close to another city: leave three hexes between them.', 'Muy cerca de otra ciudad: dejá tres casillas en el medio.'],
  'why.found.enemy-territory': ['This land is theirs.', 'Esta tierra es ajena.'],
  'why.found.off-map': ['There is nothing out there.', 'Ahí no hay nada.'],
  'why.found.no': ['Not a place for a city.', 'Acá no se puede fundar.'],
  'why.build.farm': ['A farm wants plains or desert.', 'La chacra pide llano o desierto.'],
  'why.build.mine': ['A mine wants a hill.', 'La mina pide una loma.'],
  'why.build.road': ['No road goes through here.', 'Por acá no pasa un camino.'],
  'why.build.already-built': ['There is {what} here already.', 'Acá ya hay {what}.'],
  'why.build.city-tile': ['A city is a road already.', 'La ciudad ya hace de camino.'],
  'why.build.water': ['Nothing is built on water.', 'Sobre el agua no se construye.'],
  'why.build.enemy-territory': ['Not on land of theirs.', 'En tierra ajena, no.'],
  'why.build.needs-tech': ['Nobody knows how: it takes {tech}.', 'Nadie sabe hacerlo: falta {tech}.'],
  'why.build.needs-more': ['Nobody knows how yet.', 'Nadie sabe hacerlo todavía.'],
  'why.build.not-a-worker': ['Only Workers build.', 'Eso lo hacen los obreros.'],
  'why.build.no': ['Not here.', 'Acá no.'],
  'why.claim.water': ['Nobody can claim water.', 'El agua no es de nadie.'],
  'why.claim.already-owned': ['That land is already yours.', 'Esa tierra ya es tuya.'],
  'why.claim.city-borders': ['That land goes with its city.', 'Esa tierra va con su ciudad.'],
  'why.claim.off-map': ['There is nothing out there.', 'Ahí no hay nada.'],
  'why.claim.no': ['Nobody can claim that land.', 'Esa tierra no la puede tomar nadie.'],
  'why.claim.next': ['Claim a hex next to this unit', 'Elegí una casilla de al lado'],
  'why.claim.taken': ['Beat whoever stands there first', 'Primero hay que sacar al que está parado ahí'],
  'why.claim.cannot': ['{who} carries no flag', '{who} no lleva bandera'],
  'why.acted': ['{who} is done for today', '{who} ya hizo lo suyo por hoy'],
  'why.unarmed': ['{who} does not fight', '{who} no pelea'],
  'why.siege.none': ['There is no rival city here.', 'Acá no hay ciudad ajena.'],
  'why.siege.civilian': ['{who} cannot besiege a city.', '{who} no sirve para sitiar.'],
  'why.siege.far': ['Go next to the city first.', 'Primero hay que arrimarse a la ciudad.'],
  'why.siege.acted': ['It already acted this turn.', 'Por hoy ya hizo lo suyo.'],
  'why.siege.weak': ['Too weak: a blow costs {blow} life.', 'No le da: cada golpe cuesta {blow} de vida.'],
  'why.siege.moves': ['Not enough moves left for a blow: next turn.', 'No le quedan pasos para un golpe: mañana.'],
  'why.siege.held': ['Somebody is defending it', 'Hay alguien que la defiende'],
  'why.way.none': ['There is no way there', 'No hay por dónde llegar'],
  'why.way.mate': ['{who} shuts the only way: move it first', '{who} tapa el único paso: corré a ese primero'],
  'why.way.mate.in': ['{who} in {city} shuts the only way: move it first', '{who}, en {city}, tapa el único paso: corré a ese primero'],
  'why.there': ['It is already there', 'Ya está ahí'],
  'why.unseen': ['Nobody has seen that place yet: it goes as far as you know the land', 'Eso no lo vio nadie: va hasta donde conocés'],
  'why.pick.settler': ['Pick a Pioneer first', 'Primero elegí a quien va a fundar'],
  'why.pick.worker': ['Pick a Worker first', 'Primero elegí a un obrero'],
  'why.pick.city': ['Pick one of your cities first', 'Primero elegí una de tus ciudades'],
  'why.pick.anyone': ['Pick somebody who can still act', 'Elegí a alguien que todavía pueda'],
  'why.watching': ['Two AIs play: they pick what their cities build', 'Juegan dos IA: ellas deciden qué se construye'],

  // ---- The city card ----
  'city.one': ['One soul.', 'Una sola alma.'],
  'city.many': ['{n} people.', 'Son {n}.'],
  'city.full': ['No food to spare.', 'No sobra comida.'],
  'city.grows': ['{n} next turn.', 'Mañana, {n}.'],
  'city.grows.in': ['{n} in {turns}.', '{n} en {turns}.'],
  'city.siege': ['Besieged. It falls in {n} blow.|Besieged. It falls in {n} blows.', 'Sitiada. Cae con {n} golpe.|Sitiada. Cae con {n} golpes.'],
  'city.neighbour': ['The neighbour lives here.', 'Acá vive el vecino.'],
  'city.theirs': ['Theirs.', 'Es ajena.'],
  'city.theirs.first': ['Their first city.', 'La primera que tuvieron.'],
  'city.close': ['Close the city', 'Cerrar la ciudad'],
  'city.next': ['And next', 'Y después'],
  'city.pick': ['What will it build?', '¿Qué hacemos?'],
  'city.holds': ['It holds out for', 'Aguanta'],
  'city.holds.says': ['Holds out against {left} of {max} blows', 'Aguanta {left} de {max} golpes'],
  'city.idle': ['Idle hands', 'Manos quietas'],
  'city.idle.do': ['Pick something to build.', 'Elegí algo para hacer.'],
  'city.empty': ['Nothing on the bench', 'La mesa está vacía'],
  'city.idle.tag': ['IDLE', 'QUIETA'],
  'city.drop': ['Drop it', 'Dejarlo'],
  'city.drop.why': ['Stop building {what} (what was done is lost)', 'Dejar de hacer {what} (lo hecho se pierde)'],
  'city.next.off': ['{what} is next in line: tap to take it off', '{what} es lo que sigue: tocá para sacarlo'],
  'city.cost': ['{what}: {cost} production', '{what}: {cost} de oficio'],
  'city.more': ['More', 'Más'],
  'city.less': ['Less', 'Menos'],
  'city.fold': ['fold it', 'plegar'],
  'city.others': ['{n} other|{n} others', '{n} cosa más|{n} cosas más'],
  'city.hint.theirs': ['Beat whoever defends it, then besiege it: {n} blow, and each one costs {blow} life.|Beat whoever defends it, then besiege it: {n} blows, and each one costs {blow} life.', 'Sacá a quien la defiende y sitiála: {n} golpe, y cada uno cuesta {blow} de vida.|Sacá a quien la defiende y sitiála: {n} golpes, y cada uno cuesta {blow} de vida.'],
  'city.hint.neighbour': ['Nobody here did you any harm. It can be besieged all the same: {n} blow.|Nobody here did you any harm. It can be besieged all the same: {n} blows.', 'Acá nadie te hizo nada. Sitiar se puede igual: {n} golpe.|Acá nadie te hizo nada. Sitiar se puede igual: {n} golpes.'],
  'city.hint.watching': ['Two AIs play: this one decides for itself.', 'Juegan dos IA: esta decide sola.'],
  'city.hint.before': ['Start the match to choose what this city builds.', 'Primero arrancá la partida.'],
  'city.hint.wait': ['You can change it on your turn.', 'Lo cambiás cuando te toque.'],
  'city.figures': ['Food {food} of {need}, +{gain} a turn. Production +{prod}. Science +{sci}.', 'Comida {food} de {need}, +{gain} por día. Oficio +{prod}. Saber +{sci}.'],
  'city.land': ['Its land: {what}.', 'En su tierra: {what}.'],
  'city.farms': ['{n} farm|{n} farms', '{n} chacra|{n} chacras'],
  'city.mines': ['{n} mine|{n} mines', '{n} mina|{n} minas'],
  'city.roads': ['{n} road|{n} roads', '{n} camino|{n} caminos'],
  'city.goods': ['Treasures: {what}.', 'Tesoros: {what}.'],
  'city.good': ['{what} ({gives})', '{what} ({gives})'],
  'city.good.many': ['{what} x{n} ({gives} each)', '{what} x{n} ({gives} cada uno)'],
  'city.loot': ['From the camp: +{n} production for the next build.', 'Del campamento: +{n} de oficio para la próxima obra.'],
  'city.built': ['Built: {what}.', 'Ya hay: {what}.'],
  'city.beacon': ['Its Beacon is sending: {n} turn to a Science win.|Its Beacon is sending: {n} turns to a Science win.', 'Su Faro está llamando: falta {n} día para ganar por Ciencia.|Su Faro está llamando: faltan {n} días para ganar por Ciencia.'],
  'city.studying': ['Studying {what}, {when}.', 'Se estudia {what}, {when}.'],
  'city.studying.no': ['Nobody is studying anything.', 'Nadie estudia nada.'],
  'city.studying.all': ['There is nothing left to study.', 'No queda nada por estudiar.'],
  'city.studying.none': ['no science', 'sin saber'],
  'city.change': ['Change', 'Cambiar'],
  'city.change.why': ['Pick what your people study', 'Elegir qué estudia tu gente'],
  'eta.none': ['nobody works on it', 'nadie lo trabaja'],
  'eta.more': ['{count} turn more|{count} turns more', '{count} día más|{count} días más'],
  'eta.short.none': ['no hands', 'sin manos'],
  'eta.production.none': ['no production', 'sin oficio'],

  // ---- The bar and the corner ----
  'bar.turn': ['Turn', 'Día'],
  'bar.name': ['Turn and what you have', 'El día y lo que tenés'],
  'bar.have': ['What you have', 'Lo que tenés'],
  'bar.food': ['Food: {n} in store, +{gain} a turn', 'Comida: {n} guardada, +{gain} por día'],
  'bar.prod': ['Production: {n} a turn', 'Oficio: {n} por día'],
  'bar.sci': ['Science: {n} into this research, +{gain} a turn', 'Saber: {n} puesto en este estudio, +{gain} por día'],
  'bar.sci.idle': ['Science: {n} a turn, and nothing to study', 'Saber: {n} por día, y nadie estudia nada'],
  'bar.people': ['People: {n} in your cities', 'Gente: {n} en tus ciudades'],
  'bar.says': ['Turn {turn}. {book}', 'Día {turn}. {book}'],
  'bar.says.of': ['Turn {turn} of {limit}. {book}', 'Día {turn} de {limit}. {book}'],
  'bar.open': ['Open the notebook', 'Abrir el cuaderno'],
  'bar.close': ['Close the notebook', 'Cerrar el cuaderno'],
  'bar.open.new': ['Open the notebook, {n} new', 'Abrir el cuaderno, {n} sin leer'],
  'map.says': ['Hex map. Drag to pan, wheel or pinch to zoom, click or tap to select.', 'Mapa de hexágonos. Arrastrá para moverlo, rueda o pellizco para acercar, toque para elegir.'],
  'map.says.3d': ['Hex map in relief. Drag to pan, right drag or two fingers to turn and tilt, wheel or pinch to zoom, click or tap to select.', 'Mapa de hexágonos en relieve. Arrastrá para moverlo, botón derecho o dos dedos para girarlo e inclinarlo, rueda o pellizco para acercar, toque para elegir.'],
  'sun.end': ['End turn', 'Cerrar el día'],
  'sun.start': ['Start match', 'Empezar'],
  'sun.again': ['New match', 'Otra partida'],
  'sun.again.why': ['Pick a rival and play again.', 'Elegí rival y jugá de nuevo.'],
  'sun.round': ['Run round', 'Otra vuelta'],
  'sun.rounding': ['Round running', 'Jugando'],
  'sun.wait': ['Bots are playing', 'Juegan los bots'],
  'sun.llm': ['Both sides are played by a language model.', 'Los dos lados los juega un modelo de lenguaje.'],
  'sun.builtin': ['The built-in AI plays both sides.', 'La IA de la casa juega los dos lados.'],
  'sun.none': ['Every unit has acted.', 'Ya hicieron todos lo suyo.'],
  'sun.idle': ['{n} unit can still act.|{n} units can still act.', 'Queda {n} sin moverse.|Quedan {n} sin moverse.'],
  'sun.cities': ['{n} city is not building anything.|{n} cities are not building anything.', 'Hay {n} ciudad sin nada que hacer.|Hay {n} ciudades sin nada que hacer.'],
  'sun.says': ['{label} (Enter or E). {note}', '{label} (Enter o E). {note}'],
  'sun.says.next': ['{label} (Enter or E). Next: {next}. {note}', '{label} (Enter o E). Lo que viene: {next}. {note}'],
  'sun.payoff': ['{what} in {n}', '{what} en {n}'],
  'sun.auto': ['Auto-play: rounds run on their own.', 'Juega solo: las vueltas pasan una tras otra.'],
  'chip.results': ['Results', 'Cómo terminó'],
  'chip.results.why': ['Show the end screen again', 'Ver el final otra vez'],
  'chip.cover': ['Back to the cover', 'A la portada'],
  'chip.cover.why': ['Change the rival and the options', 'Cambiar de rival y de opciones'],
  'chip.skip': ['Skip', 'Pasar rápido'],
  'chip.skip.why': ['Play the rest of this turn at once (tap the map or Esc)', 'Que termine de una vez (tocá el mapa o Esc)'],
  'chip.pause': ['Pause', 'Pausa'],
  'chip.pause.why': ['Stop after the round that is running', 'Frenar cuando termine esta vuelta'],
  'chip.auto': ['Auto-play', 'Que jueguen'],
  'chip.auto.why': ['Run rounds one after another until you pause', 'Una vuelta tras otra hasta que frenes'],
  'look': ['Look', 'Mirar'],
  'wait.away': ['I am off the map you see.', 'No estoy en lo que mirás.'],
  'wait.away.do': ['Find me', 'Buscame'],
  'wait.away.why': ['Bring the selected unit back into view', 'Volver a tener a la vista a quien elegiste'],
  'wait.task.why': ['Select this unit (Space)', 'Elegirlo (barra espaciadora)'],
  'wait.unit': ['Waiting for orders. The last one today.', 'Espero órdenes. No queda nadie más.'],
  'wait.units': ['Waiting for orders, and {n} more behind.', 'Espero órdenes, y hay {n} más atrás.'],
  'wait.unit.why': ['Select the next unit that can act (Space or N)', 'Elegir al próximo que puede hacer algo (barra espaciadora o N)'],
  'wait.city': ['Idle hands. What do we build?', 'Manos quietas. ¿Qué hacemos?'],
  'wait.cities': ['Idle hands here, and in {n} more.', 'Acá nadie hace nada, y en {n} más tampoco.'],
  'wait.city.do': ['Choose', 'Elegir'],
  'wait.city.why': ['Open the city and pick what it builds', 'Abrir la ciudad y elegir qué hace'],
  'first.here': ['Good land. Let us settle right here.', 'Buena tierra. Nos quedamos acá.'],
  'first.far': ['Too close to home. I will look for land further on.', 'Muy cerca de casa. Voy a buscar más lejos.'],
  'first.steps': ['Too close to home. There is good land one step away: I marked it.|Too close to home. There is good land {steps} steps away: I marked it.', 'Muy cerca de casa. Hay buena tierra a un paso: la marqué.|Muy cerca de casa. Hay buena tierra a {steps} pasos: la marqué.'],
  'first.steps.turns': ['Too close to home. There is good land {steps} steps away, {turns} turns: I marked it.', 'Muy cerca de casa. Hay buena tierra a {steps} pasos, {turns} días: la marqué.'],
  'first.flag': ['Settle here', 'Fundá acá'],
  'alert.beacon': ['{who}: Beacon {n}', '{who}: Faro, {n}'],
  'alert.beacon.says': ['{who}: Beacon, {n} turn to a Science win|{who}: Beacon, {n} turns to a Science win', '{who}: Faro, falta {n} día para ganar por Ciencia|{who}: Faro, faltan {n} días para ganar por Ciencia'],
  'alert.dominion': ['{who}: dominion {n}/{hold}', '{who}: dominio {n}/{hold}'],
  'alert.dominion.says': ['{who}: dominion held {n} of {hold} turns', '{who}: dominio sostenido {n} de {hold} días'],
  'alert.open': ['{what}. Open the ways to win', '{what}. Ver las formas de ganar'],
  'phase.player': ['Your turn', 'Te toca'],
  'phase.bot': ['Bots are playing', 'Juegan los bots'],
  'phase.neighbour': ['The neighbour is up and about', 'Anda el vecino'],
  'phase.night': ['The night goes by', 'Pasa la noche'],
  'phase.simulation': ['AIs are playing', 'Juegan las IA'],
  'phase.finished': ['Match over', 'Se terminó'],
  'phase.setup': ['Pick a rival', 'Elegí rival'],

  // ---- The rival's plate ----
  'plate.neighbour': ['Neighbour', 'Vecino'],
  'plate.thinking': ['Thinking', 'Piensa'],
  'plate.says': ['{name}. {line} See what it decided.', '{name}. {line} Ver qué decidió.'],
  'plate.says.now': ['{name}. Thinking. {line}', '{name}. Piensa. {line}'],
  'plate.beacon': ['Its Beacon is sending. One turn left.|Its Beacon is sending. {left} turns left.', 'Su Faro está llamando. Queda un día.|Su Faro está llamando. Quedan {left} días.'],
  'plate.beacon.done': ['Its Beacon got through.', 'Su Faro ya habló.'],
  'plate.siege': ['It is at the gates of {city}.', 'Está en la puerta de {city}.'],
  'plate.streak': ['It holds most of the land. One turn more.|It holds most of the land. {left} turns more.', 'Tiene casi toda la tierra. Un día más.|Tiene casi toda la tierra. {left} días más.'],
  'plate.units': ['One of its machines is in sight.|{count} of its machines are in sight.', 'Se ve una máquina suya.|Se ven {count} máquinas suyas.'],
  'plate.cities': ['You know one of its cities.|You know {count} of its cities.', 'Le conocés una ciudad.|Le conocés {count} ciudades.'],
  'plate.met': ['Out of sight, for now.', 'Fuera de vista, por ahora.'],
  'plate.unmet': ['Nobody has seen it yet.', 'Nadie lo vio todavía.'],
  'seen.research': ['Studying {what}', 'Estudia {what}'],
  'seen.produce': ['{city} starts on {what}', '{city} empieza {what}'],
  'seen.attack': ['{who} attacks {foe}', '{who} le pega a {foe}'],
  'seen.claim': ['{who} claims land', '{who} planta bandera'],
  'seen.claim.near': ['{who} claims land near {city}', '{who} planta bandera cerca de {city}'],
  'seen.found': ['{who} founds a city', '{who} funda una ciudad'],
  'seen.improve': ['{who} builds {what}', '{who} hace {what}'],
  'seen.move': ['{who} moves on', '{who} sigue camino'],
  'seen.move.near': ['{who} moves near {city}', '{who} anda cerca de {city}'],
  'seen.move.into': ['{who} moves into {city}', '{who} entra en {city}'],
  'seen.wait': ['{who} waits', '{who} espera'],
  // What an AI decided, for its page of the notebook (game.js describeAction).
  'do.nothing': ['nothing', 'nada'],
  'do.produce': ['produce {what}', 'construir {what}'],
  'do.research': ['study {what}', 'estudiar {what}'],
  'do.move': ['move {where}', 'ir {where}'],
  'do.move.on': ['move on', 'seguir camino'],
  'do.attack': ['attack', 'atacar'],
  'do.attack.who': ['attack {who} #{id}', 'atacar: {who} n.º {id}'],
  'do.attack.camp': ['attack a raider camp', 'atacar un campamento'],
  'do.attack.raiders': ['attack raiders #{id}', 'atacar saqueadores n.º {id}'],
  'do.claim': ['claim its hex', 'plantar bandera donde está'],
  'do.claim.where': ['claim the hex {where}', 'plantar bandera {where}'],
  'do.found': ['found a city', 'fundar una ciudad'],
  'do.improve': ['build {what}', 'hacer {what}'],
  'do.wait': ['wait', 'esperar'],
  'do.unit': ['{who} #{id}', '{who} n.º {id}'],
  'do.subject.research': ['Research', 'El saber'],
  'where.steps': ['{n} hex {way}|{n} hexes {way}', '{n} casilla al {way}|{n} casillas al {way}'],
  'where.way': ['{way}', 'al {way}'],
  'where.at': ['at {city}', 'en {city}'],
  'where.toward': ['toward {city}', 'hacia {city}'],
  'where.near': ['near {city}', 'cerca de {city}'],
  'compass.0': ['east', 'este'],
  'compass.1': ['northeast', 'noreste'],
  'compass.2': ['north', 'norte'],
  'compass.3': ['northwest', 'noroeste'],
  'compass.4': ['west', 'oeste'],
  'compass.5': ['southwest', 'sudoeste'],
  'compass.6': ['south', 'sur'],
  'compass.7': ['southeast', 'sudeste'],

  // ---- The notebook ----
  'book.name': ['Notebook', 'Cuaderno'],
  'book.close': ['Close', 'Cerrar'],
  'book.settings.why': ['Sound, language, view and the way out (Esc)', 'Sonido, idioma, vista y la salida (Esc)'],
  'brief.first': ['Your first turn', 'Tu primer día'],
  'brief.since': ['Turn {n}: since your last turn', 'Día {n}: lo que pasó'],
  'brief.go.hex': ['Show it on the map', 'Mostrarlo en el mapa'],
  'brief.go.research': ['Open the research', 'Ver qué se estudia'],
  'brief.go.city': ['Open the city', 'Abrir la ciudad'],
  'brief.go.unit': ['Select the unit', 'Elegir a quien es'],
  'brief.go.goals': ['Show the ways to win', 'Ver las formas de ganar'],
  'brief.intro.city': ['Pick what {city} builds', 'Elegí qué hace {city}'],
  'brief.intro.win': ['Win by {ways}, or lead the score at turn {limit}', 'Ganá por {ways}, o llegá adelante al día {limit}'],
  'brief.intro.score': ['Lead the score when turn {limit} ends', 'Llegá adelante cuando termine el día {limit}'],
  'goals.name': ['Who is ahead on each way to win (press for details)', 'Quién va adelante en cada forma de ganar (tocá para ver más)'],
  'goal.conquest': ['Conquest', 'Conquista'],
  'goal.dominion': ['Dominion', 'Dominio'],
  'goal.science': ['Science', 'Ciencia'],
  'goal.score': ['Score', 'Puntaje'],
  'goal.ended': ['End Game', 'Fin'],
  'goal.off': [' (off in this match)', ' (en esta partida no va)'],
  'goal.hidden': ['hidden by the fog', 'tapado por la niebla'],
  'goal.beacon': ['Beacon {n}', 'Faro, {n}'],
  'goal.beacon.done': ['Beacon done', 'Faro listo'],
  'goal.to': ['to turn {n}', 'hasta el día {n}'],
  'goal.conquest.says': ['Take every rival city{off}. Cities: {a} {va}, {b} {vb}.', 'Tomar todas las ciudades ajenas{off}. Ciudades: {a} {va}, {b} {vb}.'],
  'goal.dominion.says': ['Hold {target}% of the land inside your borders for {hold} turns{off}. {a} {va} ({sa}/{hold}), {b} {vb} ({sb}/{hold}).', 'Tener el {target}% de la tierra adentro de tus fronteras {hold} días seguidos{off}. {a} {va} ({sa}/{hold}), {b} {vb} ({sb}/{hold}).'],
  'goal.science.says': ['Research Deep Signal and keep a Beacon transmitting for {n} turns{off}. {a}: {va}, {b}: {vb}.', 'Estudiar la Señal profunda y mantener un Faro llamando {n} días{off}. {a}: {va}, {b}: {vb}.'],
  'goal.score.says': ['When turn {limit} ends, the higher score wins: pop + 2 per tech + 3 per city + 10 per Beacon turn. {a} {va}, {b} {vb}.{when}', 'Cuando termina el día {limit} gana quien tenga más: gente + 2 por saber + 3 por ciudad + 10 por día de Faro. {a} {va}, {b} {vb}.{when}'],
  'goal.last': [' This is the last turn.', ' Es el último día.'],
  'goal.left': [' {n} turns left.', ' Quedan {n} días.'],
  'status.against': ['You against {name}', 'Vos contra {name}'],
  'status.world': ['You and the world', 'Vos y el mundo'],
  'status.watch': ['{a} against {b}, and you watch', '{a} contra {b}, y vos mirás'],
  'status.full': ['{who}: {cities}, {units}, {land}% land, {era} era{tail}', '{who}: {cities}, {units}, {land}% de la tierra, era {era}{tail}'],
  'status.sight': ['{who} in sight: {cities}, {units}{tail}', '{who}, a la vista: {cities}, {units}{tail}'],
  'status.none': ['{who}: none in sight{tail}', '{who}: nada a la vista{tail}'],
  'status.cities': ['{n} city|{n} cities', '{n} ciudad|{n} ciudades'],
  'status.units': ['{n} unit|{n} units', '{n} unidad|{n} unidades'],
  'status.dominion': ['dominion {n}/{hold}', 'dominio {n}/{hold}'],
  'status.beacon': ['Beacon: {n} turn left|Beacon: {n} turns left', 'Faro: queda {n} día|Faro: quedan {n} días'],
  'status.beacon.done': ['Beacon: transmission complete', 'Faro: el mensaje salió'],
  'handicap': ['{who} {pct}% production and science', '{who}: {pct}% de oficio y saber'],
  'handicap.why': ['Difficulty {level}: {what}. Units have the same stats on both sides; the handicap is in every proof.', 'Dificultad {level}: {what}. Las unidades valen lo mismo de los dos lados; la ventaja queda escrita en cada huella.'],
  'tools.name': ['Map view', 'El mapa'],
  'tools.in': ['Closer', 'Acercar'],
  'tools.in.why': ['Zoom in (+)', 'Acercar (+)'],
  'tools.out': ['Farther', 'Alejar'],
  'tools.out.why': ['Zoom out (-)', 'Alejar (-)'],
  'tools.fit': ['See it all', 'Ver todo'],
  'tools.fit.why': ['Fit what you have explored to the view (F). Zoom now {n}%', 'Que entre todo lo que conocés (F). Ahora, al {n}%'],
  'tools.center': ['Center', 'Centrar'],
  'tools.center.why': ['Center on the selected unit or city', 'Centrar en lo que elegiste'],
  'tools.left': ['Turn left', 'Girar a la izquierda'],
  'tools.left.why': ['Rotate the 3D view left (Shift + Left or [)', 'Girar la vista a la izquierda (Mayúsculas + Izquierda o [)'],
  'tools.right': ['Turn right', 'Girar a la derecha'],
  'tools.right.why': ['Rotate the 3D view right (Shift + Right or ])', 'Girar la vista a la derecha (Mayúsculas + Derecha o ])'],
  'tools.north': ['North', 'Al norte'],
  'tools.north.why': ['North up, default tilt (Shift + N)', 'El norte arriba (Mayúsculas + N)'],
  'study.name': ['Research', 'El saber'],
  'study.now': ['Studying', 'Se estudia'],
  'study.why': ['Pick the next technology. Switching keeps the progress you have.', 'Elegí qué sigue. Si cambiás, lo estudiado no se pierde.'],
  'study.bar': ['Research progress', 'Cuánto se lleva estudiado'],
  'study.era': ['{who}: {era} era ({n} of {all})', '{who}: era {era} ({n} de {all})'],
  'study.option': ['{what} ({era}, {cost})', '{what} ({era}, {cost})'],
  'study.pick': ['Pick a technology', 'Elegí qué estudiar'],
  'study.all': ['Everything is researched', 'Ya se sabe todo'],
  'study.note': ['{what}: {done}/{cost} at +{n} a turn, {eta}. {why}', '{what}: {done}/{cost}, a +{n} por día, {eta}. {why}'],
  'study.eta.none': ['no science yet', 'todavía sin saber'],
  'study.eta.about': ['about {n} turns', 'unos {n} días'],
  'study.done': ['Every technology is known. Build the Beacon to win by Science.', 'Ya se sabe todo. Falta el Faro para ganar por Ciencia.'],
  'study.income': ['Science: +{n} a turn.', 'Saber: +{n} por día.'],
  'study.known': ['Known: {what}', 'Ya se sabe: {what}'],
  'study.known.none': ['Known: none yet.', 'Todavía no se sabe nada.'],
  'study.workers': ['{what}s for Workers ({gives})', '{what} para los obreros ({gives})'],
  'study.sight': ['+{n} sight for units and cities', '+{n} de vista para todos'],
  'feed.name.two': ['The two AIs', 'Las dos IA'],
  'feed.whose': ['Whose decisions', 'De quién'],
  'feed.none': ['no decisions yet', 'todavía no decidió nada'],
  'feed.none.long': ['No decisions yet: they appear here as the AI plays.', 'Todavía no decidió nada. Se anota acá a medida que juega.'],
  'feed.now': ['Its decisions, newest first', 'Lo que fue decidiendo, lo último primero'],
  'feed.now.two': ['Both sides\' decisions, newest first', 'Lo que decidió cada una, lo último primero'],
  'feed.deciding': ['{who}, deciding: {what}', '{who}, pensando: {what}'],
  'feed.playing': ['{who}, playing', '{who}, jugando'],
  'feed.on.units': ['its units', 'qué hace cada uno'],
  'feed.on.unit': ['a unit', 'qué hace uno de los suyos'],
  'feed.on.city': ['{city}: production', '{city}: qué construir'],
  'feed.on.acity': ['a city', 'una ciudad'],
  'feed.on.research': ['research', 'qué estudiar'],
  'feed.key.llm': ['the model chose', 'lo eligió el modelo'],
  'feed.key.auto': ['the heuristic stood in (budget, timeout, bad reply or unit cap)', 'lo resolvió la IA de la casa (presupuesto, demora, mala respuesta o tope)'],
  'feed.tag.heuristic': ['built-in', 'de la casa'],
  'feed.key.heuristic': ['the free AI, no provider', 'la IA gratis, sin proveedor'],
  'feed.key.fog': ['You see what it studies and builds; its unit orders, only in sight.', 'Ves qué estudia y qué construye; adonde va su gente, sólo si está a la vista.'],
  'feed.hidden': ['Orders out of sight', 'Órdenes fuera de vista'],
  'feed.hidden.more': ['Other orders out of sight', 'Otras órdenes, fuera de vista'],
  'feed.nothing': ['Nothing to decide.', 'Nada que decidir.'],
  'feed.wait': ['Deciding...', 'Pensando...'],
  'feed.free': ['heuristic, no API calls', 'IA de la casa, sin llamadas'],
  'feed.calls': ['{n}/{max} calls', '{n}/{max} llamadas'],
  'feed.note.budget': ['budget', 'presupuesto'],
  'feed.note.timeout': ['timeout', 'tardó de más'],
  'feed.note.illegal': ['illegal reply', 'respuesta imposible'],
  'feed.note.error': ['provider error', 'falló el proveedor'],
  'feed.note.worker': ['worker', 'obrero'],
  'feed.note.cap': ['unit cap', 'tope por unidad'],
  'log.name': ['Event log', 'Lo que fue pasando'],
  'log.show': ['Show events', 'Qué mostrar'],
  'log.all': ['All', 'Todo'],
  'log.combat': ['Combat', 'Peleas'],
  'log.cities': ['Cities', 'Ciudades'],
  'log.research': ['Research', 'Saber'],
  'log.turn': ['Turn {n}', 'Día {n}'],
  'log.before': ['Before the match', 'Antes de empezar'],
  'log.empty': ['Nothing has happened yet.', 'Todavía no pasó nada.'],
  'help.name': ['How to play', 'Cómo se juega'],
  'help.go': ['Tap one of your people and then tap where to go, near or far. A route is drawn with the turns it takes, and whoever is on a route walks on by itself every time you end the turn. On foot they cover 3 hexes of open ground a turn, on wheels 6; woods and hills cost double, and a road a third. They stop and say so when a rival comes into view, when they are hit, or when the way is shut. Tap the same one again, tap the water or press Esc to put it down.', 'Tocá a alguien y después tocá adonde va, cerca o lejos. Se dibuja el camino con los días que lleva, y quien está en camino sigue solo cada vez que cerrás el día. A pie hacen 3 casillas de llano por día; con ruedas, 6. El monte y la loma cuestan el doble, y un camino, la tercera parte. Frenan y avisan si aparece un rival, si les pegan o si no hay paso. Para soltar a alguien, tocalo de nuevo, tocá el agua o apretá Esc.'],
  'help.orders': ['Go to lets you move the map first and pick the place afterwards. Explore walks to what nobody has seen yet, turn after turn.', 'Ir hasta te deja mover el mapa primero y elegir el lugar después. Explorar va hacia lo que nadie vio, día tras día.'],
  'help.works': ['A Worker lays roads and fences the way you draw them: press Road or Fence, drag over the map (two fingers still move it) and press Do it. A farm or a mine feeds the city that works its hex. A watchtower sees five hexes around, six on a hill, with nobody up there. No raider crosses a fence, and your people do; a hex takes a farm, a mine, a tower or a fence, and a road besides.', 'El obrero hace los caminos y los cercos como los dibujás: apretá Camino o Cerco, arrastrá sobre el mapa (con dos dedos lo seguís moviendo) y apretá Hacerlo. La chacra y la mina le rinden a la ciudad que trabaja esa casilla. La torre ve cinco casillas a la redonda, seis en una loma, sin nadie arriba. Ningún saqueador cruza un cerco, y los tuyos sí. En cada casilla entra una chacra, una mina, una torre o un cerco, y además un camino.'],
  'help.names': ['Tap the name on a card to change it, be it a city or somebody. A Worker puts up signs with your words, and flags of yours go anywhere you have seen: the news calls the places by those names. The map is in the corner and in this notebook: touch it to go there.', 'Tocá el nombre en una ficha para cambiarlo, sea ciudad o persona. El obrero clava carteles con tus palabras, y los banderines van donde quieras, si ya lo viste: las noticias llaman a los lugares por esos nombres. El mapa está en la esquina y en este cuaderno: lo tocás y vas ahí.'],
  'help.siege': ['Taking a city is a siege. First beat whoever defends it. Then every blow from a soldier next to it costs that soldier 12 of its life, ends its turn and takes 1 off what the city holds out: 6, plus 4 with Ramparts, plus 1 for every two people. At 0 the soldier walks in and the city is yours. Leave it alone for one whole turn and it is as strong as before. Pioneers and Workers cannot besiege.', 'Tomar una ciudad es sitiarla. Primero hay que sacar a quien la defiende. Después, cada golpe de un soldado que esté al lado le cuesta 12 de vida, le termina el día y le saca 1 al aguante de la ciudad: 6, más 4 si tiene muralla, más 1 cada dos personas. En 0 el soldado entra y la ciudad es tuya. Si la dejás en paz un día entero, vuelve a estar como nueva. Pioneros y obreros no sitian.'],
  'help.city': ['Tap one of your cities to pick what it builds. The sun in the corner ends the turn: it has a long ray for each one that can still do something.', 'Tocá una ciudad tuya para elegir qué hace. El sol de la esquina cierra el día: tiene un rayo largo por cada uno que todavía puede hacer algo.'],
  'help.science': ['Your cities make science every turn. Pick what to study under Research: each technology opens new units and buildings, and the eras run Frontier, Foundry, Circuit, Orbital. Research Deep Signal, build the Beacon, and keep it transmitting for 5 turns to win by Science.', 'Tus ciudades juntan saber todos los días. En El saber elegís qué se estudia: cada cosa abre unidades y edificios nuevos, y las eras son Frontera, Fragua, Circuito y Órbita. Con la Señal profunda podés levantar el Faro: si llama 5 días seguidos, ganás por Ciencia.'],
  'help.fight': ['Fights: stand next to an enemy and tap it. Its card, or the pointer over the enemy, says first what the blow would deal and take back. Hills, forest, a city, its Ramparts and a fortified defender (a unit that rested with all its moves) cut the damage; infantry beats mounted, mounted beats armor, armor beats infantry. A blow that destroys its target takes no counter. Units promote after a few fights; units left without orders fortify at End turn, and rested units heal.', 'Pelear: arrimate y tocalo. La ficha, o el puntero encima del otro, dice antes cuánto sacás y cuánto recibís. La loma, el monte, la ciudad, su muralla y quien está atrincherado aguantan más; el de a pie le gana al montado, el montado al blindado y el blindado al de a pie. Si el golpe lo voltea, no devuelve. Quien pelea un poco sube de nivel; quien queda sin órdenes se atrinchera al cerrar el día, y descansando se cura.'],
  'help.raiders': ['From turn 8 raider camps appear away from the capitals. Their raiders walk to the nearest city, raid it if nobody guards it (then ride home for a few turns) and fight anyone in the way. Clear a camp for +15 production in your nearest city. Iron, horses, gems and spices add yields to a city working their hex.', 'Desde el día 8 aparecen campamentos de saqueadores, lejos de las capitales. Van a la ciudad más cercana, la saquean si nadie la cuida (y se vuelven unos días) y pelean con quien se cruce. Limpiar un campamento da +15 de oficio a tu ciudad más cercana. Hierro, caballos, gemas y especias le rinden a la ciudad que trabaje esa casilla.'],
  'help.end': ['A match ends by Conquest, Dominion, Science, or at the turn limit (60 turns on a small map, 75 standard, 90 large), where the higher score wins: pop + 2 per tech + 3 per city + 10 per Beacon turn. The strip at the top of this notebook shows who is ahead on each.', 'Una partida termina por Conquista, Dominio o Ciencia, o cuando se acaban los días (60 en un mapa chico, 75 en el mediano, 90 en el grande): ahí gana quien tenga más puntaje, que es gente + 2 por saber + 3 por ciudad + 10 por día de Faro. Arriba, en este cuaderno, se ve quién va adelante en cada cosa.'],
  'help.world': ['In World nobody wins and there is no last turn. The island is all yours or, if you like, shared with a calm neighbour who never starts a fight. Raiders still ride. There is room for 2 people, for 2 more with every city and for 1 more with every three who live in them, up to one for every four hexes of island; pioneers do not count. Now and then one of your people has an idea: it is not a duty, and what gets done stays written in this notebook.', 'En Mundo nadie gana y no hay último día. La isla es toda tuya o, si querés, compartida con un vecino tranquilo que no empieza ninguna pelea. Los saqueadores siguen dando vueltas. Entran 2 personas, 2 más por cada ciudad y 1 más cada tres vecinos, hasta uno cada cuatro casillas de isla; las pioneras no cuentan. Cada tanto alguien de tu gente tiene una idea: no es una obligación, y lo que se hace queda escrito en este cuaderno.'],
  'help.rival': ['The rival runs its whole empire: research, what each city builds and every unit. What it decided, and why, is on its page of this notebook, each line tagged LLM (the model chose), auto (the heuristic stood in: the turn budget ran out, the provider timed out or failed, it answered with an illegal move, or a unit used up its 3 asks) or built-in (the free AI). When two AIs play, each side has a tab, and Auto-play runs rounds until you pause.', 'El rival maneja todo lo suyo: qué estudia, qué hace cada ciudad y adonde va cada uno. Lo que decidió, y por qué, está en su página de este cuaderno. Cada renglón dice LLM (lo eligió el modelo), auto (lo resolvió la IA de la casa: se acabó el presupuesto, el proveedor tardó o falló, contestó algo imposible, o la unidad ya había preguntado 3 veces) o de la casa (la IA gratis). Si juegan dos IA, cada una tiene su pestaña, y Que jueguen pasa las vueltas solas hasta que frenes.'],
  'help.keys': ['Keys: G go to, X explore, B found a city, C claim land, I farm or mine, R road, L fence, T watchtower and K sign with a Worker, J plants a flag, H rest, Space or N the next unit, P the next city, Enter or E ends the turn, Esc puts things down and then opens the pause. With somebody picked, the arrows point at a hex and Enter gives the order there. WASD pans, and so do the arrows with nobody picked, + and - zoom, F shows all you know, V switches 2D and 3D, M mutes. In 3D: Shift + arrows or [ and ] turn and tilt, Shift + N faces north.', 'Teclas: G ir hasta, X explorar, B fundar, C plantar bandera, I chacra o mina, R camino, L cerco, T torre y K cartel con un obrero, J clava un banderín, H acampar, barra espaciadora o N el que sigue, P la ciudad que sigue, Enter o E cierra el día, Esc suelta lo elegido y después abre la pausa. Con alguien elegido, las flechas apuntan una casilla y Enter da la orden ahí. WASD mueve el mapa, y sin nadie elegido también las flechas, + y - acercan, F muestra todo lo que conocés, V cambia entre 2D y 3D, M calla el sonido. En 3D: Mayúsculas + flechas o [ y ] giran e inclinan, Mayúsculas + N pone el norte arriba.'],
  'credits.art': ['Art: Unciv', 'Dibujos: Unciv'],
  'credits.sound': ['Sound: original, made for this game', 'Sonido: original, hecho para este juego'],
  'credits.models': ['3D models: units and cities made with', 'Modelos 3D: unidades y ciudades hechas con'],

  // ---- The cover ----
  'cover.play': ['Play', 'Jugar'],
  'cover.again': ['Play again', 'De nuevo'],
  'cover.making': ['Making land', 'Haciendo tierra'],
  'cover.continue': ['Continue', 'Seguir'],
  'cover.continue.where': ['{city}, turn {n}, {when}', '{city}, día {n}, {when}'],
  'cover.continue.nowhere': ['turn {n}, {when}', 'día {n}, {when}'],
  'cover.continue.where.world': ['World, turn {turn}, {n} done, {when}|World, turn {turn}, {n} done, {when}', 'Mundo, día {turn}, {n} logro, {when}|Mundo, día {turn}, {n} logros, {when}'],
  'cover.continue.new.world': ['World, turn {turn}, {when}', 'Mundo, día {turn}, {when}'],
  'cover.continue.says': ['Go on with the match against {rival}', 'Seguir la partida contra {rival}'],
  'cover.continue.world': ['Go on with your world', 'Seguir con tu mundo'],
  'cover.continue.bad': ['it could not be opened', 'no se pudo abrir'],
  'cover.continue.rules': ['it was played by other rules', 'se jugó con otras reglas'],
  'cover.world': ['World', 'Mundo'],
  'cover.world.line': ['no rival, no end, no rush', 'sin rival, sin final, sin apuro'],
  'cover.settings': ['Settings', 'Ajustes'],
  'cover.machine': ['Machine room', 'Sala de máquinas'],
  'cover.who': ['Who goes?', '¿Quién va?'],
  'cover.rival': ['Your rival', 'Tu rival'],
  'cover.replace': ['a new one, the old one goes', 'una nueva, y chau la otra'],
  'cover.sure': ['Sure?', '¿Seguro?'],
  'cover.sure.why': ['the one on turn {n} is lost', 'se pierde la del día {n}'],
  'ago.now': ['just now', 'recién'],
  'ago.minutes': ['{n} minute ago|{n} minutes ago', 'hace {n} minuto|hace {n} minutos'],
  'ago.hours': ['{n} hour ago|{n} hours ago', 'hace {n} hora|hace {n} horas'],
  'ago.yesterday': ['yesterday', 'ayer'],
  'ago.days': ['{n} day ago|{n} days ago', 'hace {n} día|hace {n} días'],
  'more.name': ['The match', 'La partida'],
  'more.open': ['The match', 'La partida'],
  'more.close': ['Close', 'Cerrar'],
  'more.who': ['Who plays', 'Quién juega'],
  'more.who.you': ['You against a rival', 'Vos contra un rival'],
  'more.who.two': ['Two AIs, and you watch', 'Dos IA, y vos mirás'],
  'more.humans': ['Plays the humans', 'Juega con los humanos'],
  'more.rival': ['Rival', 'Rival'],
  'more.difficulty': ['Difficulty', 'Dificultad'],
  'more.difficulty.why': ['A disclosed handicap on the bot side\'s production and science. Units have the same stats on both sides.', 'Una ventaja a la vista en el oficio y el saber de los bots. Las unidades valen lo mismo de los dos lados.'],
  'more.easy': ['Easy (bots work at 75%)', 'Tranquila (bots al 75%)'],
  'more.normal': ['Normal (bots work at 90%)', 'Pareja (bots al 90%)'],
  'more.hard': ['Hard (bots work at 105%)', 'Brava (bots al 105%)'],
  'level.easy': ['easy', 'tranquila'],
  'level.normal': ['normal', 'pareja'],
  'level.hard': ['hard', 'brava'],
  'more.size': ['Map size', 'Tamaño'],
  'size.small': ['Small (18 x 13)', 'Chico (18 x 13)'],
  'size.standard': ['Standard (26 x 18)', 'Mediano (26 x 18)'],
  'size.large': ['Large (32 x 20)', 'Grande (32 x 20)'],
  'more.ways': ['Ways to win', 'Se gana por'],
  'more.conquest.why': ['Take every rival city', 'Tomar todas las ciudades ajenas'],
  'more.dominion.why': ['60% of the land inside your borders, held for 3 turns', 'El 60% de la tierra adentro de tus fronteras, 3 días seguidos'],
  'more.science.why': ['Research Deep Signal and keep a Beacon transmitting for 5 turns', 'Estudiar la Señal profunda y tener un Faro llamando 5 días'],
  'more.note': ['{limit} turns. Win by {ways}, or lead the score when turn {limit} ends.', '{limit} días. Ganá por {ways}, o llegá adelante cuando termine el día {limit}.'],
  'more.note.score': ['{limit} turns. With every victory off, the score at turn {limit} decides.', '{limit} días. Sin ninguna forma de ganar, decide el puntaje del día {limit}.'],
  'more.world': ['In World', 'En Mundo'],
  'more.world.none': ['Nobody else', 'Nadie más'],
  'more.world.calm': ['A neighbour', 'Un vecino'],
  'cover.world.line.calm': ['a calm neighbour, and no end', 'un vecino tranquilo, y sin final'],
  'more.look': ['Look at the map', 'Mirar el mapa'],

  // ---- Pause and settings ----
  'pause.name': ['Pause', 'Pausa'],
  'pause.back': ['Back to the board', 'Volver al tablero'],
  'pause.cover': ['Leave it here', 'Dejarla acá'],
  'pause.cover.why': ['it stays saved', 'queda guardada'],
  'pause.cover.over': ['Back to the cover', 'A la portada'],
  'pause.end': ['Hold to end it', 'Mantené para terminar'],
  'pause.end.why': ['No way back from here', 'De acá no se vuelve'],
  'pause.end.again': ['Tap again to end', 'Otra vez y termina'],
  'set.name': ['Settings', 'Ajustes'],
  'set.close': ['Close the settings', 'Cerrar los ajustes'],
  'set.language': ['Language', 'Idioma'],
  'set.language.en': ['English', 'English'],
  'set.language.es': ['Castellano', 'Castellano'],
  'set.sound': ['Sound', 'Sonido'],
  'set.sound.on': ['Sound on', 'Con sonido'],
  'set.sound.off': ['Sound off', 'En silencio'],
  'set.sound.why': ['Mute or unmute all sound (M)', 'Callar o devolver todo el sonido (M)'],
  'set.music': ['Music', 'Música'],
  'set.effects': ['Effects', 'Efectos'],
  'set.touch': ['Touches', 'Toques'],
  'set.touch.why': ['Wood, paper and relays under your finger', 'La madera, el papel y los relés bajo el dedo'],
  'set.motion': ['Movement', 'Movimiento'],
  'set.motion.full': ['Full', 'Completo'],
  'set.motion.fast': ['Fast', 'Rápido'],
  'set.motion.off': ['Off', 'Quieto'],
  'set.view': ['View', 'Vista'],
  'set.view.2d': ['Flat, 2D', 'Plana, 2D'],
  'set.view.3d': ['Raised, 3D', 'En relieve, 3D'],
  'set.view.2d.why': ['Show the flat 2D map (V)', 'El mapa plano, en 2D (V)'],
  'set.view.3d.why': ['Show the 3D board (V)', 'El tablero en 3D (V)'],
  'set.view.no': ['This device cannot draw it', 'Este aparato no lo puede dibujar'],
  'set.view.lost': ['The drawing was lost twice: flat for today', 'El dibujo se perdió dos veces: plano por hoy'],
  'set.quality': ['Detail', 'Detalle'],
  'set.quality.auto': ['As it can', 'Lo que dé'],
  'set.quality.high': ['Fine', 'Fino'],
  'set.quality.low': ['Light', 'Liviano'],
  'set.quality.why': ['Light goes easier on the battery', 'Liviano cuida la batería'],

  // ---- The machine room ----
  'room.name': ['Machine room', 'Sala de máquinas'],
  'room.line': ['What nobody needs to play.', 'Lo que no hace falta para jugar.'],
  'room.ai': ['Who thinks for the rival', 'Quién piensa por el rival'],
  'room.ai.heuristic': ['The built-in AI (free, no network)', 'La IA de la casa (gratis, sin red)'],
  'room.ai.proxy': ['A cloud proxy (your own address)', 'Un proxy en la nube (tu dirección)'],
  'room.ai.local': ['Local, OpenAI-compatible', 'Local, compatible con OpenAI'],
  'room.ai.mcp': ['An MCP tool', 'Una herramienta MCP'],
  'room.ai.endpoint': ['Address', 'Dirección'],
  'room.ai.model': ['Model or tool', 'Modelo o herramienta'],
  'room.ai.test': ['Test it', 'Probar'],
  'room.ai.ready': ['The built-in AI is ready.', 'La IA de la casa está lista.'],
  'room.ai.set': ['{ai}, set up.', '{ai}, anotado.'],
  'room.ai.nobody': ['Nobody to ask about yet.', 'Todavía no hay por quién preguntar.'],
  'room.ai.answered': ['{ai} answered with a move.', '{ai} contestó con una jugada.'],
  'room.ai.reached': ['{ai} is there, but said nothing.', '{ai} está, pero no dijo nada.'],
  'room.ai.failed': ['It does not answer: {why}', 'No contesta: {why}'],
  'room.ai.locked': ['It cannot be changed in the middle of a match.', 'En medio de una partida no se cambia.'],
  'room.budget': ['What it may spend per turn', 'Cuánto puede gastar por día'],
  'room.calls': ['Calls', 'Llamadas'],
  'room.calls.why': ['Provider calls one side may make in a turn (1 to 60)', 'Llamadas al proveedor por lado y por día (1 a 60)'],
  'room.seconds': ['Seconds', 'Segundos'],
  'room.seconds.why': ['Seconds one side may spend waiting on its provider in a turn (2 to 120)', 'Segundos de espera por lado y por día (2 a 120)'],
  'room.budget.note': ['Each call waits 8 seconds. When it runs out, the built-in AI plays the rest and says so.', 'Cada llamada espera 8 segundos. Cuando se acaba, sigue la IA de la casa y lo avisa.'],
  'room.budget.none': ['No AI turn yet.', 'Todavía no jugó ninguna.'],
  'room.budget.free': ['The built-in AI calls nobody, so it spends nothing.', 'La IA de la casa no llama a nadie, así que no gasta.'],
  'room.budget.last.free': ['{who}, turn {turn}: built-in, no calls', '{who}, día {turn}: IA de la casa, sin llamadas'],
  'room.budget.last': ['{who}, turn {turn}: {what}', '{who}, día {turn}: {what}'],
  'room.budget.calls': ['{n} of {max} calls', '{n} de {max} llamadas'],
  'room.budget.secs': ['{n} of {max} s', '{n} de {max} s'],
  'room.budget.late': ['{n} timed out', '{n} tardaron de más'],
  'room.budget.failed': ['{n} failed', '{n} fallaron'],
  'room.budget.auto': ['{n} on auto', '{n} en auto'],
  'room.seed': ['Seed of the island', 'Semilla de la isla'],
  'room.seed.why': ['The same seed and size always give the same island. Blank, any one.', 'La misma semilla y el mismo tamaño dan siempre la misma isla. En blanco, cualquiera.'],
  'room.seed.any': ['Any one', 'Cualquiera'],
  'room.seed.now': ['Any one (now {n})', 'Cualquiera (ahora {n})'],
  'room.island': ['Another island', 'Otra isla'],
  'room.match': ['The match, as a file', 'La partida, en un archivo'],
  'room.export': ['Export', 'Exportar'],
  'room.export.why': ['Save the match to a file', 'Guardar la partida en un archivo'],
  'room.import': ['Import', 'Importar'],
  'room.import.why': ['Open a match from a file: it takes the place of the saved one', 'Abrir una partida desde un archivo: ocupa el lugar de la guardada'],
  'room.export.none': ['There is no match to take out.', 'No hay ninguna partida para sacar.'],
  'room.export.done': ['Saved as {file}.', 'Guardada como {file}.'],
  'room.import.work': ['I am going over it turn by turn, to see that it adds up.', 'La repaso día por día, a ver si cierra. Ya va.'],
  'room.import.done': ['It fits. Going there.', 'Encajó. Vamos para allá.'],
  'room.import.broken': ['That file is not a match.', 'Ese archivo no es una partida.'],
  'room.import.rules': ['That match was played by other rules.', 'Esa partida se jugó con otras reglas.'],
  'room.import.touched': ['Somebody changed that file: it does not play out the way it says.', 'A ese archivo lo tocaron: no se juega como dice.'],
  'room.import.over': ['That match is over: nothing is left to play.', 'Esa partida ya terminó: no queda nada que jugar.'],
  'room.print': ['Fingerprint', 'Huella'],
  'room.print.none': ['No match, no fingerprint.', 'Sin partida no hay huella.'],
  'room.print.why': ['The same orders always leave the same one', 'Las mismas órdenes dejan siempre la misma'],
  'room.rules': ['Rules {v}', 'Reglas {v}'],
  'room.proofs': ['Snapshots of each turn', 'Fotos de cada día'],
  'room.proofs.n': ['{n} snapshot|{n} snapshots', '{n} foto|{n} fotos'],
  'room.proof': ['Take one now', 'Sacar una'],
  'room.proof.why': ['Take a snapshot of this turn', 'Sacar la foto de este día'],
  'room.proofs.export': ['Export them', 'Exportarlas'],
  'room.proofs.export.why': ['Export the snapshots as JSON', 'Exportar las fotos en JSON'],
  'room.wallet': ['Wallet', 'Billetera'],
  'room.wallet.on': ['Connected: matches are written on the hub contract.', 'Conectada: las partidas quedan escritas en el contrato del hub.'],
  'room.wallet.off': ['None: you play for practice, with nothing at stake.', 'Ninguna: jugás de práctica, sin nada en juego.'],
  'room.wallet.do': ['Connect', 'Conectar'],
  'room.contract': ['Hub contract, on testnet', 'Contrato del hub, en la red de prueba'],
  'room.eyes': ['Whose eyes', 'Con qué ojos'],
  'room.eyes.why': ['Whose fog the board shows while two AIs play', 'Qué niebla muestra el tablero cuando juegan dos IA'],
  'room.eyes.a': ['What the first one sees', 'Los de la primera'],
  'room.eyes.b': ['What the other one sees', 'Los de la otra'],
  'room.eyes.all': ['The whole map', 'El mapa entero'],

  // ---- The end of a match ----
  'end.again': ['Play again', 'De nuevo'],
  'end.map': ['See the map', 'Ver el mapa'],
  'end.export': ['Export proofs', 'Exportar huellas'],
  'end.scores': ['Final score', 'Puntaje final'],
  'end.graph': ['Score by turn', 'Puntaje por día'],
  'end.victory': ['Victory on turn {n}', 'Ganaste el día {n}'],
  'end.defeat': ['Defeat on turn {n}', 'Perdiste el día {n}'],
  'end.draw': ['Draw on turn {n}', 'Empate el día {n}'],
  'end.ended': ['Ended on turn {n}', 'Cortada el día {n}'],
  'end.won': ['{who} won on turn {n}', '{who} ganó el día {n}'],
  'end.ahead': ['{who} ahead', '{who} iba adelante'],
  'end.ahead.human': ['You were ahead', 'Ibas adelante'],
  'end.ahead.bot': ['They were ahead', 'Iban adelante ellos'],
  'end.level': ['Nobody ahead', 'Iban parejos'],
  'end.head.human': ['Humans win', 'Ganó tu gente'],
  'end.head.bot': ['Bots win', 'Ganaron los bots'],
  'end.head.side': ['{who} wins', 'Gana {who}'],
  'end.head.by': ['{win} by {how}', '{win}, por {how}'],
  'end.head.draw': ['Draw', 'Empate'],
  'end.head.draw.by': ['Draw by {how}', 'Empate por {how}'],
  'end.why.conquest.human': ['The bots had no city and no Seeder left.', 'A los bots no les quedó ciudad ni sembradora.'],
  'end.why.conquest.bot': ['You had no city and no Pioneer left.', 'No te quedó ciudad ni nadie que funde otra.'],
  'end.why.conquest.side': ['{who} had no city and nobody to found another.', '{who} se quedó sin ciudades y sin nadie que funde otra.'],
  'end.why.conquest.draw': ['Both sides lost every city, and everyone who could found another.', 'Los dos perdieron todas las ciudades y a quien podía fundar otra.'],
  'end.why.science': ['{who} kept a Beacon sending for {n} turns.', '{who}: el Faro llamó {n} días seguidos.'],
  'end.why.science.draw': ['Both Beacons got through on the same turn.', 'Los dos Faros llegaron el mismo día.'],
  'end.why.dominion': ['{who} held {pct}% of the land for {n} turns.', '{who}: el {pct}% de la tierra, {n} días seguidos.'],
  'end.why.score': ['Turn {n} was the last: {who} led the score {a} to {b}.', 'El día {n} era el último: {who}, adelante por {a} a {b}.'],
  'end.why.score.tie': ['Turn {n} was the last: level at {a}, decided by cities, then learning, then people.', 'El día {n} era el último: iguales en {a}, y decidieron las ciudades, el saber y la gente, en ese orden.'],
  'end.why.score.draw': ['Turn {n} was the last, and everything was level ({a} to {b}).', 'El día {n} era el último, y estaba todo igual ({a} a {b}).'],
  'end.world': ['You leave the island', 'Dejás la isla'],
  'end.world.why': ['It goes on without you. This is what stays.', 'Sigue sin vos. Esto es lo que queda.'],
  'end.why.ended': ['You stopped it before anybody won. Whoever was ahead does not count it.', 'La cortaste antes de que ganara alguien. Ir adelante no cuenta.'],
  'end.col.cities': ['Cities', 'Ciudades'],
  'end.col.pop': ['People', 'Gente'],
  'end.col.techs': ['Learning', 'Saber'],
  'end.col.beacon': ['Beacon', 'Faro'],
  'end.col.score': ['Score', 'Puntaje'],
  'end.mark.era': ['{who} reached the {era} era', '{who}: era {era}'],
  'end.mark.beacon': ['{who} lit the Beacon', '{who}: se encendió el Faro'],
  'end.mark.lost': ['{who} lost a city', '{who}: una ciudad menos'],
  'end.mark': ['Turn {n}: {what}', 'Día {n}: {what}'],
  'end.stopped': ['Ended at turn {n}: {how}', 'Cortada el día {n}: {how}'],
  'end.stopped.ahead': ['{who} ahead ({a} to {b})', '{who} adelante ({a} a {b})'],
  'end.stopped.level': ['level ({a} to {b})', 'parejos ({a} a {b})'],

  // The stamp over a face that has fallen (retratos-sello.js): capitals only.
  'seal.people': ['FALLEN', 'CAYÓ'],
  'seal.machine': ['SCRAP', 'CHATARRA'],

  // ---- The news: who did what (game.js reportEvents and its neighbours) ----
  // {who} is fighter() of voces.js, a person, or whoever plays that side.
  'who.yours': ['Your {what}', 'Tu {what}'],
  'who.yours.hit': ['your {what}', 'tu {what}'],
  'who.rival': ['Rival {what}', '{A} rival'],
  'who.rival.hit': ['a rival {what}', '{a} rival'],
  // In a World it is a neighbour, not a rival.
  'who.neighbour': ['The neighbour\'s {what}', '{A} del vecino'],
  'who.neighbour.hit': ['the neighbour\'s {what}', '{a} del vecino'],
  'who.aneighbour': ['somebody of the neighbour', 'alguien del vecino'],
  'who.raider': ['Raider', 'Un saqueador'],
  'who.raider.hit': ['a raider', 'un saqueador'],
  'who.raiders': ['raiders', 'saqueadores'],
  'who.camp': ['Raider camp', 'El campamento'],
  'who.camp.hit': ['a raider camp', 'un campamento de saqueadores'],
  'who.of': ['{what} of {side}', '{what} de {side}'],
  'who.somebody': ['somebody', 'alguien'],
  'who.arival': ['a rival', 'un rival'],
  'near': [' near {city}', ' cerca de {city}'],
  'news.moved': ['{who} moved', '{who} se movió'],
  'news.attack': ['{who} attacks {foe}: deals {deal}, {back}', '{who} le pega a {foe}: saca {deal}, {back}'],
  'news.attack.mods': ['{who} attacks {foe}: deals {deal}, {back} ({mods})', '{who} le pega a {foe}: saca {deal}, {back} ({mods})'],
  'news.fell': ['{who} fell', '{who} cayó'],
  'news.fell.own': ['{who} fell in its own attack', '{who} cayó en su propio ataque'],
  'news.fell.walls': ['{who} fell under the walls', '{who} cayó al pie de la muralla'],
  'news.destroyed': ['{who} destroyed', '{who} quedó hecho chatarra'],
  'news.destroyed.own': ['{who} destroyed in its own attack', '{who} se rompió en su propio ataque'],
  'news.destroyed.walls': ['{who} destroyed under the walls', '{who} se rompió al pie de la muralla'],
  'news.promoted': ['{who} is level {n} now: hits harder, holds longer', '{who} ya es nivel {n}: pega y aguanta más'],
  'news.camp': ['We cleared a raider camp', 'Limpiamos un campamento de saqueadores'],
  'news.camp.for': ['We cleared a raider camp: +{n} production for {city}', 'Limpiamos un campamento: +{n} de oficio para {city}'],
  'news.camp.other': ['{who} cleared a raider camp', '{who} limpió un campamento de saqueadores'],
  'news.camp.seen': ['Raider camp sighted{near}: clear it for +{n} production', 'Hay un campamento de saqueadores{near}: limpiarlo da +{n} de oficio'],
  'news.camp.ride': ['Raiders ride out of a camp{near}', 'Salieron saqueadores de un campamento{near}'],
  'news.raid': ['Raiders plundered {city}: {loss}', 'Saquearon {city}: {loss}'],
  'news.raid.prod': ['-{n} production', '-{n} de oficio'],
  'news.raid.food': ['-{n} food', '-{n} de comida'],
  'news.raid.none': ['nothing left to take', 'no quedaba nada'],
  'news.beacon.dark': ['Our Beacon in {city} went dark', 'Se apagó nuestro Faro en {city}'],
  'news.beacon.dark.other': ['{who} lost the Beacon in {city}: it went dark', 'A {who} se le apagó el Faro de {city}'],
  'news.beacon.lost': ['We lost our Beacon', 'Perdimos el Faro'],
  'news.beacon.lost.other': ['{who} lost its Beacon', '{who} perdió su Faro'],
  'news.beacon.lit': ['{city} lit our Beacon: {n} turns and it is done, if the city stands', '{city} encendió nuestro Faro: {n} días y está, si la ciudad aguanta'],
  'news.beacon.lit.other': ['{city} lit a Beacon: {who} wins by Science in {n} turns unless the city falls', '{city} encendió un Faro: {who} gana por Ciencia en {n} días si la ciudad no cae'],
  'news.beacon.left': ['Our Beacon in {city}: {n} turn to go|Our Beacon in {city}: {n} turns to go', 'Nuestro Faro en {city}: falta {n} día|Nuestro Faro en {city}: faltan {n} días'],
  'news.beacon.left.other': ['{who}, Beacon in {city}: {n} turn to a Science win|{who}, Beacon in {city}: {n} turns to a Science win', '{who}, Faro en {city}: falta {n} día para que gane|{who}, Faro en {city}: faltan {n} días para que gane'],
  'news.razed': ['We razed {city}', 'Arrasamos {city}'],
  'news.razed.other': ['{who} razed {city}', '{who} arrasó {city}'],
  'news.captured': ['{city} is ours now ({n} people)', '{city} ahora es nuestra ({n} adentro)'],
  'news.captured.other': ['{who} took {city} ({n} people)', '{who} tomó {city} ({n} adentro)'],
  'news.founded': ['We founded {city}', 'Fundamos {city}'],
  'news.founded.other': ['{who} founded {city}{near}', '{who} fundó {city}{near}'],
  'news.claimed': ['{who} claimed the land', '{who} plantó bandera'],
  'news.claimed.near': ['{who} claimed land{near}', '{who} plantó bandera{near}'],
  'news.work.start': ['{who} starts on {what}{near}: {turns}', '{who} empieza {what}{near}: {turns}'],
  'news.work.left': ['{who} left {what} half done{near}', '{who} dejó {what} a medio hacer{near}'],
  'news.work.cannot': ['The land no longer takes {what}{near}', 'La tierra ya no admite {what}{near}'],
  'news.work.done': ['There is {what} now{near}: {gives}', 'Ya hay {what}{near}: {gives}'],
  'news.siege': ['{city} is under siege', 'Están sitiando {city}'],
  'news.siege.blow': ['{who} strikes at {city}: {left} of {max} left', '{who} golpea {city}: quedan {left} de {max}'],
  'news.siege.ours': ['{who} besieges {city}: {left} of {max} left, -{blow} life', '{who} sitia {city}: quedan {left} de {max}, -{blow} de vida'],
  'news.halt': ['{who} stays here', '{who} se queda acá'],
  'news.explore': ['{who} goes exploring', '{who} sale a explorar'],
  'news.go': ['{who} sets off: {turns} to get there', '{who} sale: {turns} de camino'],
  'news.arrived': ['{who} got there', '{who} llegó'],
  'news.explored': ['{who} has nothing new left to see', '{who} ya no tiene nada nuevo que ver'],
  'news.stopped': ['{who} stopped: {why}', '{who} frenó: {why}'],
  'news.stop.enemy': ['{foe} in sight', '{foe} a la vista'],
  'news.stop.hurt': ['it was hit', 'le pegaron'],
  'news.stop.weak': ['it is badly hurt', 'le queda poca vida'],
  'news.stop.blocked': ['the way is blocked', 'no hay paso'],
  'news.queued': ['{city}: {what} is on the list', '{city} anotó {what}'],
  'news.unqueued': ['{city}: {what} is off the list', '{city}: se borró {what}'],
  'news.idle': ['Idle hands: {cities}. Tap the city to pick what it builds.', 'Manos quietas: {cities}. Tocá la ciudad y elegí qué hace.'],
  'news.blocked': ['{city}: {what} is ready, but there is no room to stand', '{city} terminó {what}, pero no hay dónde pararse'],
  'news.trained': ['{city} trained {what}', '{city} formó {what}'],
  'news.trained.other': ['{who} trained {what} in {city}', '{who} formó {what} en {city}'],
  'news.built': ['{city} built {what}', '{city} levantó {what}'],
  'news.built.other': ['{who} built {what} in {city}', '{who} levantó {what} en {city}'],
  'news.grew': ['{city} grew: {n} people now', '{city} creció: ya son {n}'],
  'news.grew.other': ['{who}: {n} people in {city} now', '{who}: ya son {n} en {city}'],
  'news.waiting': ['{city}: {what} is ready, waiting for a second person', '{city} ya tiene {what}: sale cuando haya dos en la ciudad'],
  'news.studying': ['We are studying {what}. It can be changed in the notebook.', 'Estamos estudiando {what}. Se cambia en el cuaderno.'],
  'news.studied': ['We know {what} now', 'Ya sabemos {what}'],
  'news.studied.opens': ['We know {what} now: {opens}', 'Ya sabemos {what}: {opens}'],
  'news.studied.other': ['{who} learned {what}', '{who} aprendió {what}'],
  'news.era': ['We are in the {era} era', 'Entramos en la era {era}'],
  'news.era.other': ['{who} entered the {era} era', '{who} entró en la era {era}'],
  'news.rests': ['{who} digs in: +25% defence, and heals overnight', '{who} se atrinchera: +25% de defensa, y se cura de noche'],
  'news.rests.short': ['{who} rests this turn', '{who} descansa por hoy'],
  'news.rested': ['{n} idle unit digs in: +25% defence, and heals|{n} idle units dig in: +25% defence, and heal', '{n} sin órdenes se atrinchera: +25% de defensa, y se cura|{n} sin órdenes se atrincheran: +25% de defensa, y se curan'],
  'news.claiming': ['Claim: tap a hex with a gold outline', 'Plantar bandera: tocá una casilla con borde ocre'],
  'news.claiming.off': ['Claim cancelled', 'La bandera se queda enrollada'],
  'news.all.acted': ['Every unit has acted this turn', 'Por hoy ya hicieron todos lo suyo'],
  'news.left5': ['5 turns left. Then the higher score wins.', 'Quedan 5 días. Después gana quien tenga más puntaje.'],
  'news.left1': ['The last turn. The higher score wins.', 'El último día. Gana quien tenga más puntaje.'],
  'news.rival.turn': ['It is the turn of {who}', 'Le toca a {who}'],
  'news.banner': ['Turn {n}: your move', 'Día {n}: te toca'],
  'news.closed': ['Turn {n} is over. Fingerprint {print}', 'Terminó el día {n}. Huella {print}'],
  'news.round': ['Round {n}: {who}. Fingerprint {print}', 'Vuelta {n}: {who}. Huella {print}'],
  'news.finished': ['Match over: {how}', 'Se terminó: {how}'],
  'news.ready': ['Found cities, feed them, learn everything, and win your way.', 'Fundá ciudades, dales de comer, aprendé todo y ganá a tu manera.'],
  'news.map': ['A {size} island, seed {seed}', 'Isla: {size}, semilla {seed}'],
  'news.map.bad': ['No island came out of that seed. Try another.', 'De esa semilla no salió ninguna isla. Probá con otra.'],
  'news.goals': ['Win by {ways}, or lead the score when turn {limit} ends.', 'Ganá por {ways}, o llegá adelante cuando termine el día {limit}.'],
  'news.goals.score': ['The score decides when turn {limit} ends.', 'Decide el puntaje, cuando termine el día {limit}.'],
  'news.handicap': ['Difficulty {level}: {what}.', 'Dificultad {level}: {what}.'],
  'news.practice': ['A practice match, with nothing at stake: {who}', 'Partida de práctica, sin nada en juego: {who}'],
  'news.onchain': ['Written on the contract ({tx}): {who}', 'Quedó escrita en el contrato ({tx}): {who}'],
  'news.onchain.end': ['The result is on the contract ({tx})', 'El resultado quedó en el contrato ({tx})'],
  'news.auto.on': ['They play on their own. Pause stops them after the round.', 'Juegan solas. Con Pausa frenan al terminar la vuelta.'],
  'news.auto.off': ['Paused.', 'En pausa.'],
  'news.auto.ending': ['Paused: this round ends, then they wait.', 'En pausa: termina esta vuelta y esperan.'],
  'news.ai.short': ['{who}: {what}. The built-in AI played the rest.', '{who}: {what}. El resto lo jugó la IA de la casa.'],
  'news.ai.silent': ['{who} did not answer: the built-in AI plays instead', '{who} no contestó: juega la IA de la casa'],
  'news.ai.calls': ['{n} call|{n} calls', '{n} llamada|{n} llamadas'],
  'news.rival.pick': ['Rival: {who}', 'Rival: {who}'],
  'news.provider': ['Who thinks for the rival: {who}', 'Piensa por el rival: {who}'],
  'news.wallet': ['Wallet connected: {who}', 'Billetera conectada: {who}'],
  'news.proof.kept': ['The snapshot stays on this device', 'La foto queda en este aparato'],
  'news.proof.sent': ['The snapshot was sent: {id}', 'La foto se mandó: {id}'],
  'news.proofs.none': ['There are no snapshots yet.', 'Todavía no hay fotos.'],
  'news.proofs.out': ['{n} snapshot exported|{n} snapshots exported', '{n} foto exportada|{n} fotos exportadas'],
  'news.test': ['Test mode: science x10. It does not count for the hub.', 'Modo de prueba: saber x10. No cuenta para el hub.'],

  // Over the map, under the pointer (input.js).
  'tip.camp': ['Raider camp, {hp}/{max}: clear it for +{n} production', 'Campamento de saqueadores, {hp}/{max}: limpiarlo da +{n} de oficio'],
  'tip.camp.guarded': ['Raider camp, {hp}/{max}, guarded: clear it for +{n} production', 'Campamento de saqueadores, {hp}/{max}, con guardia: limpiarlo da +{n} de oficio'],
  'tip.camp.old': ['Raider camp (last seen here)', 'Campamento de saqueadores (visto acá hace un rato)'],
  'tip.good': ['{what}: {gives} for a city that works it', '{what}: {gives} para la ciudad que lo trabaje'],
  'tip.camp.next': ['Raider camp: go next to it', 'Campamento de saqueadores: arrimate'],
  'tip.foe.next': ['{who}: go next to it', '{who}: arrimate'],
  'tip.siege': ['Besiege {city}: {left} of {max} left, costs {blow} life', 'Sitiar {city}: quedan {left} de {max}, cuesta {blow} de vida'],
  'tip.moves': ['{a} of {b}', '{a} de {b}'],
  'tip.moves.n': ['{n} move|{n} moves', '{n} paso|{n} pasos'],
  'tip.today': ['This turn', 'Hoy mismo'],

  // The view (render.js).
  'view.none': ['This browser cannot draw the board in relief: here is the flat one.', 'Este navegador no puede dibujar el tablero en relieve: va el plano.'],
  'view.lost': ['The drawing of the board was lost: here is the flat one.', 'Se perdió el dibujo del tablero: va el plano.'],
  'view.lost.twice': ['The drawing was lost twice: flat for today.', 'El dibujo se perdió dos veces: por hoy, plano.'],
  'view.failed': ['The board in relief did not start: here is the flat one.', 'El tablero en relieve no arrancó: va el plano.'],
  'view.slow': ['The board in relief was too much for this device: here is the flat one. It can be changed in Settings.', 'El tablero en relieve era mucho para este aparato: va el plano. Se cambia en Ajustes.'],
  'motion.full': ['Movement: full. Press for fast (A)', 'Movimiento: completo. Apretá para rápido (A)'],
  'motion.fast': ['Movement: fast. Press for full (A)', 'Movimiento: rápido. Apretá para completo (A)'],
  'motion.off': ['Movement: off. Press to turn it on (A)', 'Movimiento: quieto. Apretá para moverlo (A)'],

  // The turn briefing (briefing.js).
  'brief.captured': ['{city} fell to {who}', '{city} cayó en manos de {who}'],
  'brief.captured.many': ['{cities} fell', 'Cayeron {cities}'],
  'brief.razed': ['{city} was razed by {who}', '{who}: {city} quedó arrasada'],
  'brief.besieged': ['{city} is under siege: {left} of {max} left', 'Sitian {city}: quedan {left} de {max}'],
  'brief.besieged.many': ['{cities} are under siege', 'Sitian {cities}'],
  'brief.trips.halted': ['{n} trips cut short. {text}', '{n} viajes cortados. {text}'],
  'brief.trips.arrived': ['{n} trips done. {text}', '{n} viajes terminados. {text}'],
  'brief.lost': ['{who} lost{near}', 'Perdimos: {who}{near}'],
  'brief.lost.many': ['{n} lost, the last{near}', 'Perdimos {n}, el último{near}'],
  'brief.plundered': ['Raiders raided {city}: {loss}', 'Saquearon {city}: {loss}'],
  'brief.plundered.none': ['Raiders raided {city}', 'Saquearon {city}'],
  'brief.sighted': ['{who} sighted{near}', 'Se vio: {who}{near}'],
  'brief.sighted.many': ['{n} foes sighted, nearest: {who}{near}', 'Se vieron {n}. El más cercano: {who}{near}'],
  'brief.sighted.rival': ['Rival {what}', '{what} rival'],
  'brief.sighted.neighbour': ['The neighbour\'s {what}', '{what} del vecino'],
  'brief.sighted.neighbour.city': ['{city}, where the neighbour lives', '{city}, donde vive el vecino'],
  'brief.sighted.city': ['Rival city {city}', '{city}, ciudad ajena'],
  'brief.tech': ['{what} researched', 'Ya sabemos {what}'],
  'brief.tech.era': ['{era} era: {what} researched', 'Era {era}: ya sabemos {what}'],
  'brief.tech.opens': [', opens {what}', ', que abre {what}'],
  'brief.grew': ['{city} grew: {n} people now', '{city} creció: ya son {n}'],
  'brief.grew.many': ['{cities} grew', 'Crecieron {cities}'],
  'brief.built': ['{city} built {what}', '{city} terminó {what}'],

  // Said by the page itself, not by anybody.
  'work.farm': ['FARM {n}', 'CHACRA {n}'],
  'work.mine': ['MINE {n}', 'MINA {n}'],
  'work.road': ['ROAD {n}', 'CAMINO {n}'],
};

// ---- Block A: the one cycle and the saved match (part 2a) ----------------------

const A = {
  // The match that is kept by itself (libro.js bookTrouble says which).
  'saved.back': ['Back where you left it: turn {n}', 'Donde la dejaste: día {n}'],
  'saved.broken': ['The saved match is damaged and cannot be opened. Start another one.', 'La partida guardada está rota y no se puede abrir. Empezá otra.'],
  'saved.rules': ['The saved match was played by other rules and cannot go on. Start another one.', 'La partida guardada es de otras reglas y no puede seguir. Empezá otra.'],
  'saved.touched': ['Somebody changed the saved match and it no longer adds up. Start another one.', 'Alguien tocó la partida guardada y ya no cierra. Empezá otra.'],
  'saved.over': ['That match is over: there is nothing left to play.', 'Esa partida ya terminó: no queda nada por jugar.'],
  'saved.busy': ['Wait until the others have played.', 'Esperá a que terminen de jugar los demás.'],
  // The cursor of the keyboard: what is there, and what Enter does.
  'land.plains': ['Plains', 'Llano'],
  'land.desert': ['Desert', 'Desierto'],
  'land.forest': ['Forest', 'Monte'],
  'land.hill': ['Hill', 'Loma'],
  'land.water': ['Water', 'Agua'],
  'land.unseen': ['Nobody has seen this yet', 'Esto no lo vio nadie todavía'],
  'cursor.go': ['{what}: {turns}', '{what}: {turns}'],
  'cursor.claim': ['{what}: claim it', '{what}: plantar bandera'],
  'cursor.pick': ['Pick {who}', 'Elegir a {who}'],
  'why.claim.none': ['No loose land next to this one', 'No hay tierra suelta al lado'],
  'saved.full': ['This browser keeps nothing: the match is lost if you close it.', 'Este navegador no guarda nada: si lo cerrás, la partida se pierde.'],
};

// ---- Block B: the World (part 2b) ------------------------------------------------

const B = {
  // The goals of a world (metas.js): aim.<id> is its name in the record, .ask is
  // whoever has the idea talking (.brief, on a phone) and .done is the news.
  // {place} and {other} are cities.
  'aim.neighbours': ['A second city', 'Una segunda ciudad'],
  'aim.neighbours.ask': ['One city on its own gets lonely. With a second one we would have neighbours.', 'Una ciudad sola se aburre. Con otra ya tendríamos vecinos.'],
  'aim.neighbours.brief': ['Shall we found another city?', '¿Fundamos otra ciudad?'],
  'aim.neighbours.done': ['{place} is standing. We have neighbours.', 'Ya está en pie {place}. Tenemos vecinos.'],
  'aim.field': ['The first land worked', 'La primera tierra trabajada'],
  'aim.field.ask': ['Give me three turns next to the city and you have a farm.', 'Dame tres días al lado de la ciudad y tenés una chacra.'],
  'aim.field.brief': ['Give me three turns and you have a farm', 'En tres días te hago una chacra'],
  'aim.field.done': ['First land worked. From today it gives more.', 'Primera tierra trabajada. Desde hoy rinde más.'],
  'aim.road': ['A road between two cities', 'Un camino entre dos ciudades'],
  'aim.road.ask': ['From {place} to {other} it is all mud. I can lay a road.', 'De {place} a {other} se va por el barro. Yo hago el camino.'],
  'aim.road.brief': ['I can lay a road from {place} to {other}', 'Yo hago el camino de {place} a {other}'],
  'aim.road.done': ['{place} and {other} have their road. You are there in no time.', '{place} y {other} ya tienen su camino. Se llega en nada.'],
  'aim.camps': ['The last raider camp', 'El último campamento'],
  'aim.camps.ask': ['With a raider camp out there nobody sleeps well. Shall we clear them out?', 'Con un campamento ahí afuera no se duerme bien. ¿Los sacamos?'],
  'aim.camps.brief': ['Shall we clear that raider camp?', '¿Sacamos ese campamento?'],
  'aim.camps.done': ['That was the last camp. Tonight we sleep.', 'Era el último campamento. Hoy se duerme.'],
  'aim.trades': ['The four trades', 'Los cuatro oficios'],
  'aim.trades.ask': ['A pioneer, a worker, a warrior and somebody who drives. I would like to see the four at one table.', 'Una pionera, un obrero, un guerrero y alguien que maneje. Quiero ver a los cuatro en una mesa.'],
  'aim.trades.brief': ['I want to see the four trades at one table', 'Quiero ver juntos a los cuatro oficios'],
  'aim.trades.done': ['The four trades at one table. The bread barely went round.', 'Los cuatro oficios en la misma mesa. El pan alcanzó justo.'],
  'aim.four': ['Four cities', 'Cuatro ciudades'],
  'aim.four.ask': ['Further on there is good land with nobody on it. We could be four cities.', 'Más allá hay tierra buena y no hay nadie. Podríamos ser cuatro ciudades.'],
  'aim.four.brief': ['We could be four cities', 'Podríamos ser cuatro ciudades'],
  'aim.four.done': ['With {place} we are four cities.', 'Con {place} ya somos cuatro ciudades.'],
  'aim.island': ['The whole island', 'La isla entera'],
  'aim.island.ask': ['There is land missing from this map. I want to see the whole island.', 'A este mapa le falta tierra. Quiero ver la isla entera.'],
  'aim.island.brief': ['I want to see the whole island', 'Quiero ver la isla entera'],
  'aim.island.done': ['No land left to see. I know the island from end to end.', 'No queda tierra sin ver. Conozco la isla de punta a punta.'],
  'aim.ten': ['A city of ten', 'Una ciudad de diez'],
  'aim.ten.ask': ['{place} has {have} people. With farms around it, it gets to ten.', 'En {place} son {have}. Con chacras alrededor llega a diez.'],
  'aim.ten.brief': ['{place} could get to ten people', '{place} puede llegar a diez'],
  'aim.ten.done': ['{place} has ten people. I no longer know every name.', 'En {place} ya son diez. No me sé todos los nombres.'],
  'aim.neighbour': ['The people next door', 'El vecino'],
  'aim.neighbour.ask': ['I saw smoke that is not ours. Somebody else lives on this island.', 'Vi humo que no es nuestro. En esta isla vive alguien más.'],
  'aim.neighbour.brief': ['Somebody else lives on this island', 'En esta isla vive alguien más'],
  'aim.neighbour.done': ['That is {place}. They looked at us, we looked at them, and that was all.', 'Esa es {place}. Nos miraron, los miramos, y nada más.'],
  'aim.fields': ['A city with all its land worked', 'Una ciudad con toda su tierra trabajada'],
  'aim.fields.ask': ['Around {place} there is land doing nothing. I would work all of it.', 'Alrededor de {place} hay tierra sin hacer nada. Yo la trabajaría toda.'],
  'aim.fields.brief': ['I would work all the land of {place}', 'Yo trabajaría toda la tierra de {place}'],
  'aim.fields.done': ['Around {place} there is not a foot of idle land left.', 'Alrededor de {place} no queda un palmo sin trabajar.'],
  'aim.roads': ['A road to every city', 'Camino a todas las ciudades'],
  'aim.roads.ask': ['There are cities with no road yet. The next one goes from {place} to {other}.', 'Quedan ciudades sin camino. El que sigue va de {place} a {other}.'],
  'aim.roads.brief': ['A road is missing, from {place} to {other}', 'Falta el camino de {place} a {other}'],
  'aim.roads.done': ['There is a road to every city. You could walk it with your eyes shut.', 'Hay camino a todas las ciudades. Se va con los ojos cerrados.'],
  'aim.whole': ['A city with everything', 'Una ciudad con todo'],
  'aim.whole.ask': ['{place} has {have} of the {need} buildings. I would finish the set.', '{place} tiene {have} de los {need} edificios. Yo le haría los que faltan.'],
  'aim.whole.brief': ['{place} could have every building', '{place} podría tener todos los edificios'],
  'aim.whole.done': ['{place} has every building there is. I counted them twice.', '{place} tiene todos los edificios. Los conté dos veces.'],
  'aim.beacon': ['The Beacon', 'El Faro'],
  'aim.beacon.ask': ['Before I get old I want to see a Beacon. It takes the Deep Signal.', 'Antes de que se me pase la vida quiero ver un Faro. Hace falta la Señal profunda.'],
  'aim.beacon.brief': ['I want to see a Beacon before I get old', 'Algún día quiero ver un Faro'],
  'aim.beacon.done': ['The Beacon of {place} is lit. You can see it from the whole island.', 'El Faro de {place} está prendido. Se ve desde toda la isla.'],
  'aim.saber': ['All there is to know', 'Todo lo que hay para saber'],
  'aim.saber.ask': ['We know {have} things out of {need}. Somebody has to finish the book.', 'Sabemos {have} cosas de {need}. Alguien tiene que terminar el libro.'],
  'aim.saber.brief': ['Somebody has to finish the book', 'Alguien tiene que terminar el libro'],
  'aim.saber.done': ['The book is finished. Now we have to read it again.', 'Se terminó el libro. Ahora hay que leerlo de nuevo.'],
  'aim.fifty': ['Fifty people', 'Cincuenta personas'],
  'aim.fifty.ask': ['I counted doors: {have} people, all the cities together. We could be fifty.', 'Conté puertas: somos {have} entre todas las ciudades. Podríamos ser cincuenta.'],
  'aim.fifty.brief': ['We could be fifty people', 'Podríamos ser cincuenta'],
  'aim.fifty.done': ['We are fifty. When I came there was one fire.', 'Somos cincuenta. Cuando llegué había un solo fuego.'],
  'aim.half': ['Half the island', 'Media isla'],
  'aim.half.ask': ['We look after {have}% of the island. I would stop at half.', 'Cuidamos el {have}% de la isla. Yo pararía en la mitad.'],
  'aim.half.brief': ['I would stop at half the island', 'Yo pararía en la mitad de la isla'],
  'aim.half.done': ['Half the island is ours to look after. That is a lot of fence.', 'Media isla es nuestra. Es mucho alambrado para cuidar.'],
  'aim.twenty': ['A city of twenty', 'Una ciudad de veinte'],
  'aim.twenty.ask': ['{place} has {have} people. At twenty I will call it a big city.', 'En {place} son {have}. Con veinte la llamo ciudad grande.'],
  'aim.twenty.brief': ['{place} could get to twenty people', '{place} puede llegar a veinte'],
  'aim.twenty.done': ['{place} has twenty people. A big city, as I said.', 'En {place} ya son veinte. Ciudad grande, como dije.'],
  'aim.tencamps': ['Ten camps cleared', 'Diez campamentos sacados'],
  'aim.tencamps.ask': ['We have cleared {have} camps. They keep coming back, and so do we.', 'Ya sacamos {have} campamentos. Ellos vuelven, y nosotros también.'],
  'aim.tencamps.brief': ['We have cleared {have} camps. Up to ten?', 'Ya sacamos {have} campamentos. ¿Vamos por diez?'],
  'aim.tencamps.done': ['Ten camps cleared. They will think twice now.', 'Diez campamentos sacados. Ahora lo van a pensar.'],
  'aim.hundred': ['A hundred turns', 'Cien días'],
  'aim.hundred.done': ['A hundred turns on the island. I have seen worse places.', 'Cien días en la isla. Vi lugares peores.'],
  'aim.year': ['A whole year', 'Un año entero'],
  'aim.year.done': ['A whole year on the island, and I still go out early.', 'Un año entero en la isla, y sigo saliendo temprano.'],
  // Around them: the raiders, the page of the notebook.
  'aim.camps.back': ['Smoke far off. The raiders are back.', 'Humo a lo lejos. Volvieron los saqueadores.'],
  'aim.now': ['{who} has an idea', '{who} tiene una idea'],
  'aim.now.none': ['Nobody asks for anything today.', 'Hoy nadie pide nada.'],
  'aim.now.why': ['An idea, not a duty: leave it and another one comes along.', 'Es una idea, no una obligación: si la dejás, aparece otra.'],
  'aim.record': ['What we got done', 'Lo que fuimos haciendo'],
  'aim.record.none': ['Nothing yet, and no hurry.', 'Todavía nada, y sin apuro.'],
  'aim.record.line': ['Turn {turn}: {what}', 'Día {turn}: {what}'],
  'aim.how': ['{have} of {need}', '{have} de {need}'],
  'aim.how.share': ['{have}% of {need}%', '{have}% de {need}%'],
  'log.goals': ['Done', 'Logros'],

  // Room for people (mundo.js crowdOf).
  'short.no-room': ['no room for one more', 'no entra nadie más'],
  'short.island-full': ['the island is full', 'la isla está llena'],
  'short.no-land': ['no land left for a city', 'no queda dónde'],
  'short.pioneers-out': ['one is still looking', 'ya hay una buscando'],
  'why.queue.no-room': ['Full house. Found a city and there is room for two more; every three new neighbours make room for one.', 'Estamos completos. Con otra ciudad entran dos más, y cada tres vecinos nuevos, uno.'],
  'why.queue.island-full': ['The island is full: one of us for every four hexes of land is plenty.', 'La isla está llena: con uno de los nuestros cada cuatro casillas alcanza.'],
  'why.queue.no-land': ['There is no place left on the island for another city.', 'En la isla no queda lugar para otra ciudad.'],
  'why.queue.pioneers-out': ['There is a pioneer out for every city we have. Let one of them settle first.', 'Ya anda una pionera por cada ciudad. Primero, que funde alguna.'],
  'crowd.says': ['{people} out on the island, room for {cap}', '{people} andando por la isla, y entran {cap}'],

  // The Beacon of a world: a light, not a win. And a book with no exam.
  'news.beacon.lit.world': ['{city} lit its Beacon', '{city} prendió su Faro'],
  'city.beacon.world': ['Its Beacon is lit.', 'Su Faro está prendido.'],
  'study.done.world': ['Everything there is to know is known.', 'Ya se sabe todo lo que hay para saber.'],

  // The calm neighbour, for the cover.
  'cover.world.calm.line': ['It lives on the other side and never starts a fight.', 'Vive del otro lado y no empieza ninguna pelea.'],
  'plate.calm': ['It keeps to its own land.', 'Está en lo suyo.'],
  'plate.angry': ['You hit it, and it hits back.', 'Le pegaste, y devuelve.'],
};

// ---- Block O: works drawn by hand, names, flags and the little map (part 3c) --------

const O = {
  'thing.tower': ['Watchtower', 'Torre'],
  'thing.tower.a': ['a watchtower', 'una torre'],
  'thing.fence': ['Fence', 'Cerco'],
  'thing.fence.a': ['a fence', 'un cerco'],
  'thing.sign': ['Sign', 'Cartel'],
  'thing.sign.a': ['a sign', 'un cartel'],
  'gives.tower': ['it sees five hexes around, with nobody up there', 've cinco casillas a la redonda, sin nadie arriba'],
  'gives.fence': ['raiders do not cross it', 'los saqueadores no lo cruzan'],

  // The Worker's orders.
  'order.draw.road': ['Draw it over the map and the Worker lays it, hex after hex.', 'Lo dibujás sobre el mapa y el obrero lo va haciendo, casilla por casilla.'],
  'order.draw.fence': ['Draw it over the map. Raiders have to go round; your people cross.', 'Lo dibujás sobre el mapa. Los saqueadores tienen que dar la vuelta; los tuyos pasan.'],
  'order.sign': ['Your words on a post. From then on the news calls this place that way.', 'Tus palabras en un poste. Desde ahí, las noticias llaman así a este lugar.'],
  'order.halt.work': ['Leave the work here. What you drew is kept.', 'Cortar la obra acá. Lo que dibujaste queda.'],
  'order.do': ['Do it', 'Hacerlo'],
  'short.too-many': ['too many already', 'ya hay demasiados'],
  'hint.draw': ['Drag over the map.', 'Arrastrá sobre el mapa.'],
  'hint.draw.some': ['{n} hex, {turns}.|{n} hexes, {turns}.', '{n} casilla, {turns}.|{n} casillas, {turns}.'],
  'hint.draw.none': ['Nothing left to do there.', 'Ahí no queda nada que hacer.'],
  'hint.work': ['{what}, {done} of {total}. {turns} to go, and it carries on by itself.', '{what}, {done} de {total}. Faltan {turns}, y sigue solo.'],
  'work.steps': ['{done} of {total}', '{done} de {total}'],
  'cursor.draw': ['{what}. {n} hex, {turns}|{what}. {n} hexes, {turns}', '{what}. {n} casilla, {turns}|{what}. {n} casillas, {turns}'],
  'news.road.go': ['{who} starts on the road: {turns}', '{who} empieza el camino: {turns}'],
  'news.fence.go': ['{who} starts on the fence: {turns}', '{who} empieza el cerco: {turns}'],
  'news.road.done': ['{who} finished the road{near}', '{who} terminó el camino{near}'],
  'news.fence.done': ['{who} finished the fence{near}', '{who} terminó el cerco{near}'],
  'news.stop.taken': ['{foe} is standing on the last hex', '{foe} está justo en la casilla que falta'],
  'why.draw.none': ['There is nothing to build along there', 'Por ahí no hay nada que hacer'],

  // The player's own words: one form for all of them.
  'words.name': ['What is it called?', '¿Cómo se llama?'],
  'words.sign': ['What does the sign say?', '¿Qué dice el cartel?'],
  'words.flag': ['A flag of yours', 'Un banderín tuyo'],
  'words.left': ['{n} letter left|{n} letters left', 'queda {n} letra|quedan {n} letras'],
  'words.name.back': ['Leave it blank and it is {name} again.', 'En blanco, vuelve a llamarse {name}.'],
  'words.sign.note': ['{who} puts it up right here, and that is the day gone.', 'Lo clava {who} acá mismo, y se le va el día.'],
  'words.sign.edit': ['Paint it again, or take it down.', 'Pintalo de nuevo, o sacalo.'],
  'words.flag.note': ['With words or without. It costs nothing.', 'Con palabras o sin nada. No cuesta.'],
  'words.ok': ['Done', 'Listo'],
  'words.put': ['Put it up', 'Clavar'],
  'words.off': ['Take it down', 'Sacarlo'],
  'words.leave': ['Leave it', 'Dejar'],
  'words.rename': ['Give {name} another name', 'Ponerle otro nombre a {name}'],
  'words.no.taken': ['There is a city called that already.', 'Ya hay una ciudad que se llama así.'],
  'words.no.empty': ['A sign has to say something.', 'Un cartel tiene que decir algo.'],
  'words.no.too-many': ['{n} are plenty. Take one down first.', 'Con {n} alcanza. Sacá alguno primero.'],
  'words.no.unseen': ['Nobody has seen that place yet.', 'Eso no lo vio nadie todavía.'],
  'words.no.already-acted': ['It is done for today: tomorrow.', 'Por hoy ya hizo lo suyo: mañana.'],
  'words.no.city-tile': ['This place has a name already: the city.', 'Este lugar ya tiene nombre: el de la ciudad.'],
  'words.no.no': ['Not that one.', 'Así no se puede.'],
  'news.named.city': ['{was} is called {name} now', '{was} ahora se llama {name}'],
  'news.named.unit': ['{was} goes by {name} now', 'A {was} ahora le dicen {name}'],
  'news.signed': ['{who} put up a sign: {text}', '{who} clavó un cartel: {text}'],

  // The little map.
  'map.little': ['Map of the island. It opens the list of places.', 'Mapa de la isla. Abre la lista de lugares.'],
  'map.paper': ['The island, as far as you know it. Touch it to go there.', 'La isla, hasta donde la conocés. Tocala y vas ahí.'],
  'map.name': ['The map', 'El mapa'],
  'map.flag': ['Plant a flag', 'Clavar banderín'],
  'map.flag.why': ['A mark of yours on the map (J)', 'Una marca tuya en el mapa (J)'],
  'map.flag.pick': ['Tap where it goes.', 'Tocá dónde va.'],
  'map.corner': ['Map in the corner', 'Mapa en la esquina'],
  'map.corner.why': ['Keep the little map over the board', 'Dejar el mapa chico sobre el tablero'],
  'map.places': ['Go to a place', 'Ir a un lugar'],
  'map.at': ['{n} to the {way}', '{n} al {way}'],
  'map.home': ['home', 'casa'],
  'map.is.city': ['{name}, {n} person|{name}, {n} people', '{name}, {n} persona|{name}, {n} personas'],
  'map.is.rival': ['{name}, theirs', '{name}, ajena'],
  'map.is.flag': ['A flag with nothing on it', 'Un banderín sin nada escrito'],
  'map.is.camp': ['Raider camp', 'Campamento de saqueadores'],
};

export const TEXTS = Object.freeze({ ...C, ...A, ...B, ...O });
/** The blocks, for the test that keeps a key in one of them only. */
export const BLOCKS = Object.freeze({ A, B, C, O });

// ---- Which language ----------------------------------------------------------------

const onPage = typeof document !== 'undefined';
const store = safeStorage(() => globalThis.localStorage);
const known = value => {
  const code = String(value || '').slice(0, 2).toLowerCase();
  return LANGUAGES.includes(code) ? code : null;
};

/** The first language: ?lang= of the address, then the one picked, then the browser's. */
export function firstLanguage({ search = '', stored = null, browser = [] } = {}) {
  let asked = null;
  try {
    asked = new URLSearchParams(search).get('lang');
  } catch { /* no address to read */ }
  return known(asked) || known(stored) || browser.map(known).find(Boolean) || 'en';
}

let now = onPage
  ? firstLanguage({ search: globalThis.location?.search, stored: store.get(SETTINGS_KEYS.language), browser: globalThis.navigator?.languages || [globalThis.navigator?.language] })
  : 'en';
const listeners = new Set();
const missed = new Set();

/** 'es' or 'en'. */
export function language() {
  return now;
}

/** Changes the language of the page, and keeps it. Whoever draws hears it through onLanguage. */
export function setLanguage(next) {
  const value = known(next);
  if (!value) return now;
  if (onPage) store.set(SETTINGS_KEYS.language, value);
  if (value === now) return now;
  now = value;
  if (onPage) sayPage();
  for (const listener of listeners) listener(now);
  return now;
}

/** listener(language) after every change. */
export function onLanguage(listener) {
  listeners.add(listener);
}

const fill = (line, vars) => line.replace(/\{(\w+)\}/g, (hole, name) => (vars[name] == null ? '' : String(vars[name])));

// ---- Said again --------------------------------------------------------------------
// The event log and the notebook keep lines that were said long ago. So that they
// can be said again when the language changes, every line remembers for a while how
// it was made: { k: key, v: vars }, or { f, x } for what is made out of others.
// Plain data, so it goes along with a saved match.

const MEMORY = 800;
const origins = new Map();

function remember(text, how) {
  if (!text) return text;
  origins.delete(text);
  origins.set(text, how);
  if (origins.size > MEMORY) origins.delete(origins.keys().next().value);
  return text;
}

const traced = value => (typeof value === 'string' && origins.get(value)) || value;

/** How a line was made, or null when nobody remembers (or it is the player's own). */
export const howSaid = text => origins.get(text) || null;

const AGAIN = {
  capital: x => capital(sayAgain(x)),
  line: x => inLine(sayAgain(x)),
  city: x => cityName(x),
  gives: x => givesText(x),
  all: x => listText(x.map(sayAgain)),
  any: x => listText(x.map(sayAgain), { or: true }),
};

/** The same line in the language of now, from what howSaid gave. */
export function sayAgain(how) {
  if (how === null || typeof how !== 'object') return how ?? '';
  if (how.f) return AGAIN[how.f]?.(how.x) ?? '';
  return has(how.k) ? t(how.k, Object.fromEntries(Object.entries(how.v || {}).map(([name, value]) => [name, sayAgain(value)]))) : '';
}

/** The line of a key in the language of now, with its {holes} filled from vars. */
export function t(key, vars = {}) {
  const line = lineOf(key, vars);
  const names = Object.keys(vars);
  return remember(line, names.length ? { k: key, v: Object.fromEntries(names.map(name => [name, traced(vars[name])])) } : { k: key });
}

function lineOf(key, vars) {
  const pair = TEXTS[key];
  if (!pair) {
    if (!missed.has(key)) {
      missed.add(key);
      console.warn(`No text for ${key}`);
    }
    return key;
  }
  const line = pair[LANGUAGES.indexOf(now)] ?? pair[0];
  if (vars.n === undefined || !line.includes('|')) return fill(line, vars);
  const [one, many] = line.split('|');
  return fill(Number(vars.n) === 1 ? one : many, vars);
}

/** Whether there is a line for a key. */
export const has = key => Object.hasOwn(TEXTS, key);

// ---- Names -----------------------------------------------------------------------------

const WOMEN = new Set(['alba', 'ines']);

/** 'f' or 'm': how the Spanish lines agree with somebody. Machines and soldiers are 'm'. */
export function genderOf({ person = '', unitType = '' } = {}) {
  if (person) return WOMEN.has(person) ? 'f' : 'm';
  return unitType === 'settler' ? 'f' : 'm';
}

/**
 * The name of a unit, a building, the Beacon, a farm, a mine or a road. side:
 * whose it is (the bots call their settler a Seeder); person: the one with a
 * face, when there is one; a: with its article, for the middle of a sentence.
 */
export function thing(id, { side = 'human', person = '', a = false } = {}) {
  const name = id === 'settler' && side === 'bot' ? 'seeder' : id;
  const key = `thing.${name}`;
  if (!has(key)) return String(id ?? '');
  if (a) return t(`${key}.a`);
  const own = person && `${key}.${genderOf({ person })}`;
  return t(own && has(own) ? own : key);
}

/** The name of a city, from the name the match keeps: 'Haven 2' is 'Puerto Alba 2'. */
export function cityName(name) {
  const [, first, number = ''] = String(name ?? '').match(/^(.*?)( \d+)?$/) || [];
  return has(`city.${first}`) ? remember(`${t(`city.${first}`)}${number}`, { f: 'city', x: name }) : String(name ?? '');
}

export const techName = id => (has(`tech.${id}`) ? t(`tech.${id}`) : String(id ?? ''));

/** The name of an era, from its id or from its English name, which is what the proofs keep. */
export const eraWord = era => (has(`era.${String(era).toLowerCase()}`) ? t(`era.${String(era).toLowerCase()}`) : String(era ?? ''));

/** '+1 food, +2 science', from { food, prod, sci }. */
export const givesText = (yields = {}) => remember(['food', 'prod', 'sci'].filter(id => yields[id] > 0).map(id => t(`gives.${id}`, { n: yields[id] })).join(', '), { f: 'gives', x: yields });

/** 'Haven, Kestrel Point and Lowmarsh'; or: with 'or' before the last one. */
export function listText(names, { or = false } = {}) {
  const list = [...new Set(names)];
  if (list.length < 2) return list[0] || '';
  const how = { f: or ? 'any' : 'all', x: list.map(traced) };
  let last = list.at(-1);
  let word = t(or ? 'or' : 'and', { a: list.slice(0, -1).join(', '), b: last });
  // Spanish says 'e Inés' and 'u Órbita': the ear before the grammar.
  if (now === 'es') {
    if (!or && /^h?[ií](?![aeo])/i.test(last)) word = `${list.slice(0, -1).join(', ')} e ${last}`;
    if (or && /^h?[oó]/i.test(last)) word = `${list.slice(0, -1).join(', ')} u ${last}`;
  }
  return remember(word, how);
}

/** The first letter in a capital: for a line that begins with a name of the middle. */
export const capital = text => {
  const how = origins.get(text);
  const out = text.charAt(0).toUpperCase() + text.slice(1);
  return how && out !== text ? remember(out, { f: 'capital', x: how }) : out;
};

/** A name in the middle of a line: 'your Warrior', but 'tu guerrero'. Not for people nor places. */
export const inLine = name => {
  const how = origins.get(name);
  const out = now === 'es' ? name.charAt(0).toLowerCase() + name.slice(1) : name;
  return how ? remember(out, { f: 'line', x: how }) : out;
};

// ---- The page ------------------------------------------------------------------------------
// index.html has no words of its own: data-t names the line of a node, and
// data-t-title, data-t-label and data-t-hint the ones of its title, its name
// for a screen reader and its placeholder.

const PARTS = Object.freeze({ title: 'title', label: 'aria-label', hint: 'placeholder' });

/** Writes every data-t under root in the language of now. */
export function sayPage(root = document) {
  document.documentElement.lang = now;
  for (const node of root.querySelectorAll('[data-t]')) {
    const line = t(node.dataset.t);
    if (node.textContent !== line) node.textContent = line;
  }
  for (const [part, attribute] of Object.entries(PARTS)) {
    for (const node of root.querySelectorAll(`[data-t-${part}]`)) node.setAttribute(attribute, t(node.getAttribute(`data-t-${part}`)));
  }
}
