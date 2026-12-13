const full = import.meta.glob<string>("../assets/home/*.jpg", { eager: true, query: "?url", import: "default" });
const small = import.meta.glob<string>("../assets/home/thumbs/*.jpg", { eager: true, query: "?url", import: "default" });

const LIST = [
  { id: "summit", label: "Summit", focus: "50% 12%", by: "Asim Rehman", tint: false, ink: ["#e6eaeb", "#9ba5a8"] },
  { id: "fjord", label: "Fjord", focus: "50% 40%", by: "Pengfei Liu", tint: false, ink: ["#e0e7f3", "#8ea2c4"] },
  { id: "falls", label: "Falls", focus: "62% 50%", by: "Daniel Sturgess", tint: false, ink: ["#dfe5ea", "#8b9aa7"] },
  { id: "peak", label: "Peak", focus: "62% 60%", by: "Daniel Sturgess", tint: false, ink: ["#ddf2f6", "#84bccb"] },
  { id: "haze", label: "Haze", focus: "50% 60%", by: "Matthew Stephenson", tint: false, ink: ["#d9edf5", "#73aac5"] },
  { id: "mist", label: "Mist", focus: "50% 60%", by: "Ben Hersh", tint: false, ink: ["#e1e8ed", "#93a6b4"] },
  { id: "indigo", label: "Indigo", focus: "50% 50%", by: "Richard Horvath", tint: true, ink: ["#e0e4ff", "#8f9cf5"] },
  { id: "ribbon", label: "Ribbon", focus: "30% 50%", by: "", tint: false, ink: ["#eeeeee", "#9c9c9c"] },
  { id: "orbit", label: "Orbit", focus: "26% 50%", by: "Christian Boragine", tint: false, ink: ["#eeeeee", "#9c9c9c"] },
  { id: "tide", label: "Tide", focus: "50% 50%", by: "Pawel Czerwinski", tint: true, ink: ["#d5f2f4", "#76bcc2"] },
  { id: "grain", label: "Grain", focus: "60% 50%", by: "Philipp Hubert", tint: true, ink: ["#e4f0e7", "#9db8a5"] },
  { id: "dunes", label: "Dunes", focus: "50% 50%", by: "Adrien Olichon", tint: false, ink: ["#eeeeee", "#9c9c9c"] },
] as const;

export type HomeImageId = (typeof LIST)[number]["id"];

export const HOME_IMAGES = LIST.map((item) => ({
  ...item,
  url: full[`../assets/home/${item.id}.jpg`],
  thumb: small[`../assets/home/thumbs/${item.id}.jpg`],
}));

export function homeImage(id: string | undefined) {
  return HOME_IMAGES.find((item) => item.id === id) ?? HOME_IMAGES[0];
}
