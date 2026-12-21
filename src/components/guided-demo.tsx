"use client";

import { Button } from "@/components/ui/button";
import { InputControl } from "@/components/ui/input";
import { useEffect, useRef, useState } from "react";
import { CinemaPlayer } from "./cinema-player";
import { Dialog } from "radix-ui";
import { Pause, Play, Clapperboard, ArrowLeft, ArrowRight, Check, Plus, ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { demoWorkflow } from "@/lib/providers/catalog";
import { Modal } from "./ui";
import { api } from "./api";
import css from "./guided-demo.module.css";

type Actor = {
  name: string;
  slug: string;
  images: string[];
  sample: string;
  sheet: string;
  lines: { text: string; id: string }[];
};
type Clip = { title: string; slug: string; id: string; cuts: number };
const url = (id: string) => "/api/demo/hanami/" + id;
const chapters = [
  "El corto",
  "Del rostro a la voz",
  "¿Quién habla?",
  "La risa de Marta",
  "El revelado",
  "Detrás de cámara",
];
const hints = [
  "",
  "Sigue a un personaje desde el primer retrato hasta el paseo.",
  "Identifica una voz antes de ver quién habla.",
  "Mueve el tiempo para descubrir cuándo empieza la risa.",
  "Encuentra el instante en que cambia la expresión del grupo.",
  "Elige un clip y abre su prompt de producción.",
];
const refNames = ["Rostro", "Vestuario", "Ficha", "Hoja de voz", "En escena"];
const marks: Record<string, [number, number]> = { marta: [29, 44], dani: [46, 32], lucia: [69, 54] };
const pad = (n: number) => String(n).padStart(2, "0");

export function GuidedDemo({ cast, clips, movie }: { cast: Actor[]; clips: Clip[]; movie: string }) {
  const [step, setStep] = useState(0);
  const position = useRef(0);
  const [watch, setWatch] = useState(false);
  const [person, setPerson] = useState(0);
  const [phase, setPhase] = useState(0);
  const [scene, setScene] = useState(false);
  const [clip, setClip] = useState(0);
  const [links, setLinks] = useState<Record<string, string>>({});
  const studio = links[clips[clip].slug];
  const paseo = links["el-paseo"];

  const [detail, setDetail] = useState<{ title: string; image?: string; video?: string; text?: string }>();
  const root = useRef<HTMLElement>(null);
  const [visited, setVisited] = useState<number[]>([]);
  const actor = cast[person];
  const current = clips[clip];
  useEffect(() => {
    let live = true;
    api<{ id: string; name: string }[]>("/api/projects")
      .then((rows) => rows.find((r) => r.name === "HANAMI"))
      .then(
        (row) =>
          row && api<{ project: { id: string; shots: { id: string; slug: string }[] } }>("/api/projects/" + row.id),
      )
      .then((data) => {
        if (live && data)
          setLinks(
            Object.fromEntries(
              data.project.shots.map((s) => [
                s.slug,
                "/p/" + data.project.id + "/storyboard?shot=" + s.id + "&view=video",
              ]),
            ),
          );
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  function change(i: number) {
    if (i === 1) setPhase(0);
    if (step > 0 && step !== i) setVisited((old) => (old.includes(step) ? old : [...old, step]));
    setStep(i);
    setWatch(false);
    setScene(false);

    if (root.current && root.current.getBoundingClientRect().top < -40) root.current.scrollIntoView();
  }
  async function prompt() {
    root.current?.querySelector("video")?.pause();
    try {
      const archive = await api<Record<string, string>>("/api/demo/prompts");
      setDetail({
        title: current.title + " · Prompt de producción",
        text: archive[current.slug] || "Este clip no tiene un prompt archivado.",
      });
    } catch {
      setDetail({ title: "Prompt", text: "No se ha podido abrir el archivo de producción." });
    }
  }
  return (
    <section
      ref={root}
      id="hanami"
      className={css.demo}
      aria-label="HANAMI · Visita interactiva"
      onPlayCapture={(e) => {
        root.current?.querySelectorAll("audio,video").forEach((el) => {
          if (el !== e.target) (el as HTMLMediaElement).pause();
        });
      }}
    >
      {step > 0 && (
        <div className={css.heading}>
          <Button variant="custom" onClick={() => change(0)}>
            <ArrowLeft size={18} /> HANAMI
          </Button>
          <span>VISITA GUIADA　{pad(step)} / 05</span>
          <strong>{chapters[step]}</strong>
          <p>{hints[step]}</p>
        </div>
      )}
      <div className={css.stage} data-home={step === 0} key={step}>
        {step === 0 && (
          <div className={css.hero}>
            <img
              className={css.poster}
              src="/examples/revelado.jpg"
              alt="Dani, Lucía y Marta esperan a que se revele la foto"
              fetchPriority="high"
            />
            <div className={css.intro}>
              <span>
                <b>RIUI</b>　ORIGINAL
              </span>
              <h1>HANAMI</h1>
              <div className={css.meta}>
                2026　·　1 min 14 s　·　Suspense　<small>HD</small>
              </div>
              <p>
                Tres amigos. Una cámara instantánea.
                <br />Y alguien que nadie recuerda haber visto.
              </p>
              <div className={css.row}>
                <Button variant="custom" onClick={() => setWatch(true)}>
                  <Play size={22} fill="currentColor" /> {position.current > 0 ? "Continuar" : "Reproducir"}
                </Button>
                <Button variant="custom" onClick={() => change(1)}>
                  <Clapperboard size={21} /> Visita guiada
                </Button>
              </div>
            </div>
          </div>
        )}
        <Dialog.Root open={watch} onOpenChange={setWatch}>
          <Dialog.Portal>
            <Dialog.Content aria-describedby={undefined} className={css.theater}>
              <Dialog.Title className={css.sr}>HANAMI · Montaje final</Dialog.Title>
              <CinemaPlayer
                src={url(movie)}
                poster="/examples/revelado.jpg"
                title="HANAMI"
                startAt={position.current}
                onPosition={(value) => {
                  position.current = value;
                }}
                autoPlay
                onClose={() => setWatch(false)}
                onExplore={change}
              />
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
        {step === 1 && (
          <div className={css.identity}>
            <div className={css.process}>
              {refNames.map((name, i) => (
                <Button
                  variant="custom"
                  key={name}
                  aria-pressed={i === phase}
                  onClick={() => {
                    setScene(false);

                    setPhase(i);
                  }}
                >
                  <span>{pad(i + 1)}</span>
                  {name}
                </Button>
              ))}
            </div>
            <div className={css.split}>
              <div className={css.lightbox} key={actor.slug + phase}>
                {phase < 3 ? (
                  <Button
                    className={css.enlarge}
                    aria-label={"Ampliar " + refNames[phase]}
                    onClick={() =>
                      setDetail({ title: actor.name + " · " + refNames[phase], image: actor.images[phase] })
                    }
                  >
                    <img src={url(actor.images[phase])} alt={refNames[phase] + " de " + actor.name} />
                    <span>
                      Ampliar <Plus size={15} />
                    </span>
                  </Button>
                ) : phase === 3 ? (
                  <CinemaPlayer
                    key={actor.slug}
                    autoPlay
                    src={url(actor.sheet)}
                    title={"Hoja de voz de " + actor.name}
                  />
                ) : scene ? (
                  <CinemaPlayer autoPlay src={url(clips[0].id)} title="El paseo" onEnded={() => setScene(false)} />
                ) : (
                  <div className={css.picture}>
                    <img src="/examples/reparto.jpg" alt="Marta, Dani y Lucía en el paseo del canal" />
                    {cast.map((a, i) => (
                      <Button
                        key={a.slug}
                        className={css.pin}
                        style={{ left: marks[a.slug][0] + "%", top: marks[a.slug][1] + "%" }}
                        aria-pressed={i === person}
                        onClick={() => setPerson(i)}
                      >
                        {a.name}
                      </Button>
                    ))}
                  </div>
                )}
              </div>
              <div className={css.side}>
                <div className={css.row}>
                  {cast.map((a, i) => (
                    <Button
                      variant="custom"
                      key={a.slug}
                      aria-pressed={i === person}
                      onClick={() => {
                        setPerson(i);

                        setScene(false);
                      }}
                    >
                      {a.name}
                    </Button>
                  ))}
                </div>
                <span>
                  {actor.name.toUpperCase()}　/　{pad(phase + 1)} DE 05
                </span>
                <h2>
                  {
                    [
                      "Todo empieza en la cara.",
                      "La ropa tiene su propia ficha.",
                      "Un personaje, tres vistas.",
                      "Ahora escucha.",
                      "Busca a " + actor.name + ".",
                    ][phase]
                  }
                </h2>
                {phase >= 3 && (
                  <Button
                    className={css.portrait}
                    onClick={() => {
                      root.current?.querySelector("video")?.pause();
                      setDetail({ title: "Retrato de " + actor.name, image: actor.images[0] });
                    }}
                  >
                    <img src={url(actor.images[0])} alt={actor.name} />
                    Comparar con el retrato <Plus size={15} />
                  </Button>
                )}
                <p>
                  {
                    [
                      "Fíjate en los ojos, el pelo y la forma de la sonrisa. Volverás a ver este rostro cuando empiece a hablar.",
                      "Al separar la cabeza del vestuario, la referencia aporta telas y silueta sin imponer otra cara.",
                      "El frente, la espalda y el retrato viajan juntos. La cámara puede cambiar de lado sin perder las referencias.",
                      "A la izquierda, el cuerpo. A la derecha, el gesto al pronunciar cada frase. Compara los ojos y la sonrisa con el primer retrato.",
                      [
                        "La chaqueta amarilla permite seguir a Lucía incluso de espaldas.",
                        "La bufanda roja identifica a Dani cuando gira la cabeza.",
                        "Busca el cinturón amarillo sobre el azul de Marta.",
                      ][person],
                    ][phase]
                  }
                </p>
                {phase < 4 ? (
                  <Button
                    className={css.next}
                    onClick={() => {
                      setPhase(phase + 1);
                    }}
                  >
                    {phase === 2 ? (
                      <>
                        <Play size={16} /> Ver y escuchar
                      </>
                    ) : (
                      refNames[phase + 1]
                    )}{" "}
                    <ArrowRight size={16} />
                  </Button>
                ) : (
                  <div className={css.row}>
                    <Button variant="custom" onClick={() => setScene(!scene)}>
                      {scene ? (
                        "Volver al fotograma"
                      ) : (
                        <>
                          <Play size={16} /> Ver la escena
                        </>
                      )}
                    </Button>
                    {paseo && (
                      <Link href={paseo}>
                        Abrir en Planos <ArrowUpRight size={16} />
                      </Link>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
        {step === 2 && (
          <Voice cast={cast} onSheet={(a) => setDetail({ title: "Hoja de voz · " + a.name, video: a.sheet })} />
        )}
        {(step === 3 || step === 4) && <Moment photo={step === 4} src={url(movie)} />}
        {step === 5 && (
          <div className={css.split}>
            <CinemaPlayer
              key={current.id}
              title={current.title}
              src={url(current.id)}
              poster={"/examples/hanami-" + clip + ".jpg"}
            />
            <div className={css.side}>
              <span>
                CLIP {pad(clip + 1)} / 08　·　{current.cuts} PLANOS
              </span>
              <h2>{current.title}</h2>
              <div className={css.strip}>
                {clips.map((c, i) => (
                  <Button
                    variant="custom"
                    key={c.id}
                    aria-label={c.title}
                    title={c.title}
                    aria-pressed={clip === i}
                    onClick={() => {
                      if (i !== clip) {
                        setClip(i);
                      }
                    }}
                  >
                    <img src={"/examples/hanami-" + i + ".jpg"} alt="" />
                  </Button>
                ))}
              </div>
              <p>
                Abre las instrucciones originales de {demoWorkflow.animation} y localiza el instante de cada corte.
              </p>
              <div className={css.row}>
                <Button variant="custom" onClick={prompt}>
                  Ver prompt
                </Button>
                {studio && (
                  <Link href={studio}>
                    Abrir en Planos <ArrowUpRight size={16} />
                  </Link>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {step > 0 && (
        <div className={css.bottom}>
          <span>
            {step === 0
              ? "8 clips　/　25 planos　/　3 voces"
              : step === 1
                ? demoWorkflow.identity + " · Identidad　/　" + demoWorkflow.texture + " · Texturas"
                : step === 2
                  ? "ElevenLabs　/　14 frases grabadas"
                  : step === 3
                    ? "El paseo　/　Cámara lateral · 40 mm"
                    : step === 4
                      ? "La foto　/　Montaje final"
                      : "Archivo de producción　/　720p"}
          </span>
          <Button variant="default" onClick={() => change((step + 1) % 6)}>
            {
              [
                "Descubrir el reparto",
                "Probar el oído",
                "Seguir la risa",
                "Revelar la foto",
                "Ver los ocho clips",
                "Volver al corto",
              ][step]
            }{" "}
            <ArrowRight size={16} />
          </Button>
        </div>
      )}
      <section className={css.shelf} aria-label="Capítulos de la visita">
        <h2>{step === 0 ? "Cómo se hizo HANAMI" : "Explora la producción"}</h2>
        <div className={css.cards}>
          {chapters.slice(1).map((name, i) => (
            <Button variant="custom" key={name} onClick={() => change(i + 1)} aria-pressed={step === i + 1}>
              <img alt="" src={`/examples/chapter-${i + 1}.jpg`} />
              <span>{visited.includes(i + 1) ? <Check size={16} /> : pad(i + 1)}</span>
              <strong>{name}</strong>
              <ArrowRight size={18} />
            </Button>
          ))}
        </div>
      </section>
      <Modal open={!!detail} title={detail?.title ?? ""} onClose={() => setDetail(undefined)}>
        {detail?.image && <img className={css.full} src={url(detail.image)} alt={detail.title} />}
        {detail?.video && <CinemaPlayer src={url(detail.video)} title={detail.title} />}
        {detail?.text && <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{detail.text}</pre>}
      </Modal>
    </section>
  );
}

function Voice({ cast, onSheet }: { cast: Actor[]; onSheet: (actor: Actor) => void }) {
  const [round, setRound] = useState(0);
  const [guess, setGuess] = useState<number>();
  const [heard, setHeard] = useState(false);
  const [playing, setPlaying] = useState(false);
  const audio = useRef<HTMLAudioElement>(null);
  const sequence = cast
    .flatMap((actor, i) => actor.lines.map((line, j) => ({ line, i, j })))
    .sort((a, b) => a.j - b.j || b.i - a.i);
  const { line, i: answer } = sequence[round % sequence.length];
  const actor = cast[answer];
  return (
    <div className={css.split}>
      <div className={css.quiz}>
        <img src="/examples/reparto.jpg" alt="" />
        <div>
          <span>PRUEBA DE OÍDO　/　{pad(round + 1)}</span>
          <h2>¿Quién habla?</h2>
          <audio
            key={round}
            ref={audio}
            src={url(line.id)}
            onPlay={() => {
              setHeard(true);
              setPlaying(true);
            }}
            onPause={() => setPlaying(false)}
          />
          <Button variant="custom" onClick={() => (playing ? audio.current?.pause() : void audio.current?.play())}>
            {playing ? <Pause size={16} /> : <Play size={16} />}{" "}
            {playing ? "Pausar" : heard ? "Volver a escuchar" : "Escuchar la frase"}
          </Button>
          <div className={css.row}>
            {cast.map((a, i) => (
              <Button
                variant="custom"
                key={a.slug}
                aria-pressed={guess === i}
                disabled={!heard}
                onClick={() => {
                  audio.current?.pause();
                  setGuess(i);
                }}
              >
                {a.name}
              </Button>
            ))}
          </div>
        </div>
      </div>
      <div className={css.side} aria-live="polite">
        {guess === undefined ? (
          <>
            <span>LA VOZ TAMBIÉN DA CONTINUIDAD</span>
            <h2>Escucha sin mirar.</h2>
            <p>
              Elige a quien reconoces. Después podrás comparar la frase con la muestra que usamos para definir su
              voz.
            </p>
          </>
        ) : (
          <>
            <span>{guess === answer ? "ACERTASTE" : "ERA " + actor.name.toUpperCase()}</span>
            <h2>{actor.name}</h2>
            <p>«{line.text}»</p>
            <div>
              Muestra de referencia
              <CinemaPlayer audio key={actor.slug} src={url(actor.sample)} title={actor.name} />
            </div>
            <div className={css.row}>
              <Button variant="custom" onClick={() => onSheet(actor)}>
                Ver hoja de voz
              </Button>
              <Button
                variant="custom"
                onClick={() => {
                  audio.current?.pause();
                  setRound(round + 1);
                  setGuess(undefined);
                  setHeard(false);
                  setPlaying(false);
                }}
              >
                Otra frase <ArrowRight size={16} />
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Moment({ photo, src }: { photo: boolean; src: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const beats = photo
    ? ([
        [23.35, "El papel en blanco"],
        [24.7, "Aparece la imagen"],
        [26.6, "Todavía sonríen"],
        [28.45, "Cambia la mirada"],
      ] as const)
    : ([
        [5.32, "Dani cuenta la historia"],
        [6.25, "Marta se inclina"],
        [7.45, "La mano sube"],
        [8.48, "Lucía se gira"],
      ] as const);
  const start = beats[0][0],
    end = photo ? 28.9 : 8.95;
  const [time, setTime] = useState<number>(start);
  const [playing, setPlaying] = useState(false);
  const active = beats.filter(([t]) => t <= time + 0.02).length - 1;
  function seek(t: number) {
    const v = video.current;
    if (!v) return;
    v.pause();
    v.currentTime = t;
    setTime(t);
  }
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    function tick() {
      const v = video.current;
      if (!v) return;
      if (v.currentTime >= end) {
        v.pause();
        v.currentTime = end;
        setTime(end);
        return;
      }
      setTime(v.currentTime);
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, end]);
  return (
    <div className={css.split}>
      <div className={css.viewer}>
        <video
          ref={video}
          className={css.scene}
          playsInline
          muted
          src={src}
          preload="auto"
          aria-label={photo ? "Revelado de la foto" : "Reacción del grupo"}
          onLoadedMetadata={() => seek(start)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
        />
        <div className={css.transport}>
          <Button
            variant="custom"
            aria-label={playing ? "Pausar" : "Repetir a cámara lenta"}
            onClick={() => {
              const v = video.current!;
              if (playing) return v.pause();
              v.currentTime = start;
              v.playbackRate = 0.5;
              void v.play();
            }}
          >
            {playing ? <Pause size={16} /> : <Play size={16} />} 0,5×
          </Button>
          <InputControl
            type="range"
            min={start}
            max={end}
            step={1 / 24}
            value={time}
            aria-label="Explorar fotogramas"
            onChange={(e) => seek(Number(e.target.value))}
          />
          <output>
            00:{pad(Math.floor(time))}:{pad(Math.floor(time * 24) % 24)}
          </output>
        </div>
      </div>
      <div className={css.side}>
        <span>ARRASTRA EL TIEMPO O ELIGE UN INSTANTE</span>
        <h2>{photo ? "¿Cuándo deja de hacer gracia?" : "Mira a quien escucha."}</h2>
        <p>
          {photo
            ? "El papel se revela antes de que cambien las caras. Avanza hasta encontrar la primera señal de miedo."
            : "Dani termina la frase. La respuesta de Marta empieza en los hombros y acaba en la mano."}
        </p>
        <div className={css.beats}>
          {beats.map(([t, label], i) => (
            <Button variant="custom" key={t} aria-pressed={active === i} onClick={() => seek(t)}>
              <span>{t.toFixed(2)} s</span>
              <b>{label}</b>
            </Button>
          ))}
        </div>
      </div>
    </div>
  );
}
