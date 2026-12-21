# Tripsextant

A personal travel tracker: trips, a world and US map, a travel calendar, countries and states visited, and per-trip itineraries, budgets, packing lists, clothes lists and reservations.

- **Plan map:** the Plan tab shows a street map beside your days, with a pin for every stay, activity and restaurant (restaurants show B, L or D for the meal). Pick a day, or on a wide screen just scroll, and the map shows that day's stops in order, the route between them, and rough 15-minute walk and drive rings around your hotel. Tap a pin to see which day it's on.
- **Hearts:** tap the heart on anything in Things to do. Hearted things get planned into your days; things without a heart stay as ideas and are left out. Ideas Claude suggests start without a heart. **Plan these days** plans everything you've hearted.
- **Import tickets:** on the Tickets tab, drop in a Wallet pass (.pkpass), a PDF or a screenshot, or paste a booking email. The flight or train, times, terminal, gate, seat, boarding time and booking code are filled in for you to check, and flights and trains get a boarding-pass style card. Passenger names and barcodes are never kept.
- **Trip at a glance:** the Overview opens with four widgets: what's next on the plan (and when to leave for it), days until the trip or which day you're on, the weather where you are, and how much is left to spend. Days within the next 16 days show their forecast on the Plan tab.
- **Links that find themselves:** landmarks get their official website and Instagram from Wikidata when they have one, plus a Wikipedia link. Guides can have a WhatsApp number, and Instagram handles get a Message button.
- **Money that fills itself in:** tap any price to open a keypad. Enter it per night, per person or in total, in your currency or the local one, and mark it as an estimate, booked or paid. Taxi rides between your plans and meals at restaurants you've given a $ to $$$$ price level are estimated for you. The Money tab shows paid, booked and estimated amounts, a budget for each stop and each day, and the trip total in the local currency.
- **Move between days:** every plan row has a move button to send it to another day, and on a computer you can drag a row by its photo onto another day. Moving a several-day thing moves the whole block, and you'll be told if the new day is in a different city.
- **Drive and walk times:** between each pair of places on a day, the Plan tab shows how long the drive or walk takes and how far it is, plus the trip from your hotel in the morning and back at night. Short hops are walks; longer ones are drives with a rough taxi price. Drive times don't include traffic. The arrow opens directions in Google Maps.
- **Five trip tabs:** each trip opens on Overview, Plan, Things, Money and Tickets. Packing, clothes and documents sit under **Get ready** on Overview, and guides sit beside Things to do. On a phone the tabs move to a bar at the bottom of the screen.
- **Things to do by stop:** on a trip with several stops, activities, restaurants and places to stay are grouped under each city, each with its own add box.
- **Days needed:** the Itinerary tab works out about how many days each city needs from what you add there, plus travel between them. Leave the dates empty and it plans around that estimate, or type your own number of days.
- **Budget that fills itself in:** add a cost to a hotel, restaurant, activity, plan or reservation and it is added to the right budget category (stay, food, activities, transport, shopping, cash on hand). Type your own number in a category to override it.
- **Friends and shared costs:** add friends, tag them on trips (their name pops up as you type), and see the trips you've taken together. On a trip's Budget tab, log who paid for each expense and who it's split between. **Settle up** works out who owes who, and you can mark payments as paid or copy a summary to send to the group.
- **Receipt scanning:** **Scan a receipt** takes a photo (or picks one) and fills in the amount, place and date. The text is read in your browser and the photo stays on your device.
- **Guides:** write a guide for a city, a place or activity, an event, or a whole trip, with tips and links. Add who made it, with a profile photo and their Instagram, TikTok, YouTube or website, which open with one tap.
- **Clothes:** paste a shop link and the item's photo, name and price fill in. Tap the photo to open the shop.
- **Photos:** stops, things to do, restaurants and hotels get a photo and a map location automatically, matched to the place's real location. Tap any photo to change it: pick from more photos, search for your own words, paste a link to an image, upload a photo from your device, or choose no photo. **Change banner** changes the photo at the top of any page. Photos you upload stay in this browser and are included in backups.
- **Things that take several days:** set a tour or trip in Things to do to 2–14 days (for example a 4-day horse ride) and the planner blocks out that many whole days in a row in its city. Pick a start day, or let the planner choose one.
- **Add from Things to do:** each itinerary day has a From Things to do menu, grouped by stop, and the add box suggests your things as you type. Restaurants go in a free meal slot; multi-day things start on that day.
- **Paste a schedule:** on the Itinerary tab, **Paste a schedule** turns a day-by-day plan ("Day 1: …", "Days 5 to 7: …", with times on the lines under each day) into the trip's itinerary. Drives, flights and boat rides become travel steps between stops, restaurants and activities are added to Things to do in the right city, and you see a preview before anything changes.
- **Getting from place to place:** every drive, flight, boat or train shows how you're travelling and for how long, and **Your route** shows each stop and the leg between them.
- **Restaurants by meal:** tag each restaurant Breakfast, Lunch, Dinner or Drinks. **Where to eat** shows what's planned for every meal and suggests the closest saved restaurant for any open one, based on where you are that day.
- **Links everywhere:** add a website or Instagram to anything in Things to do, and its link, Instagram and map buttons show on the card and in the itinerary.
- **Budget by stop:** on a trip with several stops, the Budget tab shows what's planned and spent in each city, plus travel between them and the whole trip.
- **Automatic day-by-day plan:** add activities, restaurants and a hotel, and the Itinerary tab plans them across your days: the best order for your cities, nearby places grouped on the same day, meals at meal times, and sunrise, sunset or night notes respected. Anything you add or change re-plans it. Edit a planned time to pin it, or turn Auto-plan off.

Open it at **https://bycre8tion.github.io/travel-hq/**

Trips, friends and expenses you add here are saved in your browser (localStorage) as you type, and stay after you close or refresh the page. They are not uploaded anywhere and do not sync between browsers or devices, so friends can't see a trip's expenses from their own phones yet.

What the app sends to other services:

- To find photos and locations, it sends the names of the places, plans and guides you add, with the trip's rough area (not your notes), to Wikipedia, Wikimedia Commons and Photon (an OpenStreetMap search by Komoot). Photo credits are shown under each photo.
- When you paste a shop link on the Clothes tab, it sends that link to r.jina.ai (by Jina AI) to read the item's photo, name and price.
- Map buttons open Google Maps with the place's name and city (or, for directions, the two places' coordinates), only when you click one. Website and Instagram buttons open the link you saved.
- To work out drive and walk times, it sends the map coordinates of two places at a time (not their names) to the FOSSGIS routing server (routing.openstreetmap.de), at most one request a second. Each route is saved in your browser so it's only asked once.
- The Plan map loads its code (MapLibre) from jsDelivr and its map tiles from OpenFreeMap, which sees the map area you're looking at. Map data © OpenStreetMap contributors.
- For the weather it sends the map coordinates of a stop, rounded to about 1 km, to [Open-Meteo](https://open-meteo.com) (weather data CC BY 4.0), at most once every 3 hours a place.
- To find a place's official website, it sends the place's map coordinates to Wikipedia's nearby-articles search, and Wikipedia article titles to Wikidata. Each place is looked up once.
- WhatsApp (wa.me) and Instagram message (ig.me) links only open those sites when you tap them.
- To convert between your currency and the local one, it asks [Exchange Rate API](https://www.exchangerate-api.com)'s free service (open.er-api.com) for today's rates, at most once a day. Only the currency code is sent. Which country uses which currency comes from the [country-to-currency](https://github.com/thiagodp/country-to-currency) list (MIT licence), built into the page.
- Each page load gets its fonts from Google Fonts and the map drawing code (d3, TopoJSON) from cdnjs. Icons are [Phosphor Icons](https://phosphoricons.com) (MIT licence), built into the page.
- The first time you scan a receipt or a ticket screenshot, it downloads the Tesseract.js text reader from jsDelivr. The photo itself is not sent anywhere.
- The first time you import a Wallet pass or a PDF, it downloads [JSZip](https://stuk.github.io/jszip/) (MIT) or Mozilla's [pdf.js](https://mozilla.github.io/pdf.js/) (Apache 2.0) from jsDelivr, checked against a fixed fingerprint. The ticket file itself is read in your browser and never uploaded.

Use **Back up** (in the banner at the top) to download a copy of your trips, guides and friends, and **Restore** to load that file in another browser or after clearing browser data. Restoring adds what's in the file and keeps what's already there.

Map data: [world-atlas](https://github.com/topojson/world-atlas) and [us-atlas](https://github.com/topojson/us-atlas) (Natural Earth and US Census Bureau).
