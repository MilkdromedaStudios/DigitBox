// Public Roblox listings. The place ID opens a game page, while the universe
// ID identifies the experience's artwork in the Roblox thumbnail API.
// The first one is the featured experience at the top of /roblox.
export const ROBLOX_EXPERIENCES = [
  { placeId: 17625359962, universeId: 6035872082, title: "RIVALS", creator: "Nosniy Games", genre: "Shooter", hue: 12 },
  { placeId: 69184822, universeId: 31970568, title: "Theme Park Tycoon 2", creator: "Den_S", genre: "Simulation", hue: 260 },
  { placeId: 4924922222, universeId: 1686885941, title: "Brookhaven RP", creator: "Brookhaven by Voldex", genre: "Roleplay", hue: 210 },
  { placeId: 920587237, universeId: 383310974, title: "Adopt Me!", creator: "Uplift Games", genre: "Roleplay", hue: 333 },
  { placeId: 15101393044, universeId: 5203828273, title: "Dress To Impress", creator: "Dress To Impress Group", genre: "Fashion", hue: 287 },
  { placeId: 1962086868, universeId: 703124385, title: "Tower of Hell", creator: "YXceptional Studios", genre: "Obby", hue: 171 },
  { placeId: 537413528, universeId: 210851291, title: "Build A Boat For Treasure", creator: "Chillz Studios", genre: "Building", hue: 207 },
  { placeId: 189707, universeId: 65241, title: "Natural Disaster Survival", creator: "Stickmasterluke", genre: "Survival", hue: 21 },
  { placeId: 6516141723, universeId: 2440500124, title: "DOORS", creator: "LSPLASH", genre: "Horror", hue: 350 },
  { placeId: 1537690962, universeId: 601130232, title: "Bee Swarm Simulator", creator: "Onett", genre: "Simulation", hue: 47 },
].map((experience) => ({ ...experience, key: `roblox:${experience.placeId}` }));
