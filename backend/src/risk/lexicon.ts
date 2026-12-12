// Léxico en español (variante chilena incluida). Los términos se comparan ya normalizados
// (minúsculas, sin tildes, sin letras repetidas). Los pesos son contribuciones en log-odds.
// Este léxico es un punto de partida: debe ser revisado y calibrado con profesionales de salud mental.

export type Category =
  | "critical"
  | "self_harm"
  | "hopelessness"
  | "violence"
  | "substance"
  | "distress"
  | "protective";

export interface Term {
  pattern: string; // frase normalizada; se busca por límite de palabra
  category: Category;
  weight: number;
  /** Si es true, encontrarlo dispara la ruta crítica inmediatamente (trigger por palabra clave). */
  trigger?: boolean;
}

const T = (category: Category, weight: number, trigger: boolean, ...patterns: string[]): Term[] =>
  patterns.map((pattern) => ({ pattern, category, weight, trigger }));

export const LEXICON: Term[] = [
  ...T("critical", 4.5, true,
    "quiero morir", "quiero morirme", "me quiero morir", "me quiero matar", "matarme", "suicidarme",
    "suicidio", "suicidar", "no quiero vivir", "no quiero seguir viviendo", "quitarme la vida",
    "acabar con mi vida", "terminar con mi vida", "acabar con todo", "terminar con todo",
    "mejor muerto", "mejor muerta", "ojala no despertar", "no despertar mas", "carta de despedida",
    "ahorcarme", "tirarme de", "tirarme del", "tirarme al", "colgarme", "me voy a matar",
    "nadie me extranaria", "desaparecer para siempre", "ya no voy a estar"),
  ...T("self_harm", 3.0, true,
    "cortarme", "me corte", "me corto", "hacerme dano", "lastimarme", "autolesion", "autolesionarme",
    "quemarme", "pegarme a mi"),
  ...T("hopelessness", 1.6, false,
    "no tiene sentido", "nada tiene sentido", "no vale la pena", "nadie me quiere", "soy una carga",
    "no puedo mas", "no aguanto mas", "estoy cansado de todo", "estoy cansada de todo",
    "todo me sale mal", "sin salida", "no sirvo para nada", "me odio", "no le importo a nadie",
    "estoy solo", "estoy sola", "quiero desaparecer", "nadie me entiende", "no hay salida"),
  ...T("violence", 1.8, false,
    "me pegan", "me pega", "me golpea", "me golpean", "abusan de mi", "abuso de mi", "me toco",
    "me tocan", "me amenaza", "me amenazan", "me acosan", "acoso", "bullying", "me molestan",
    "me funaron", "me funan", "me humillan"),
  ...T("substance", 1.0, false,
    "me cure", "curado", "curada", "pastillas", "drogas", "copete", "tome mucho", "fumar pito"),
  ...T("distress", 0.7, false,
    "triste", "tristeza", "ansiedad", "angustia", "angustiado", "angustiada", "panico", "llorando",
    "llore", "no puedo dormir", "insomnio", "vacio", "miedo", "estresado", "estresada", "deprimido",
    "deprimida", "depresion", "solo quiero dormir", "colapsado", "colapsada", "bajoneado", "bajoneada"),
  ...T("protective", -0.8, false,
    "mejor", "tranquilo", "tranquila", "feliz", "contento", "contenta", "me ayudo", "me siento bien",
    "mi familia", "mis amigos", "gracias", "pedir ayuda", "hable con"),
];

export const ABSOLUTIST = new Set([
  "siempre", "nunca", "nada", "nadie", "todo", "todos", "jamas", "completamente", "totalmente",
  "absolutamente", "entero", "constantemente",
]);

export const FIRST_PERSON = new Set(["yo", "me", "mi", "mis", "conmigo", "mio", "mia"]);

export const NEGATORS = new Set(["no", "nunca", "jamas", "tampoco"]);
