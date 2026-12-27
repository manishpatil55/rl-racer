// Fast copy of src/f1.js and src/ppo.js for long training runs. The JavaScript version stays the referee.
// clang -Ofast -mcpu=native -DACCELERATE_NEW_LAPACK -framework Accelerate tools/train.c -o train
// VECLIB_MAXIMUM_THREADS=1 ./train circuit.txt outdir seed rounds lr0 lr1 gamma entropy crashcost [resume.f32]
#include <Accelerate/Accelerate.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <sys/resource.h>

#define G 9.81f
#define DT (1.0f / 60)
#define EVERY 4
#define NPRE 11
#define NEDGE 4
#define OBS (12 + NPRE + NEDGE * 2)
#define HID 64
#define ACT 2
#define ENVS 256
#define STEPS 96
#define TOTAL (ENVS * STEPS)
#define BATCH 1024
#define PASSES 6
#define MAXSEC 25

static int N; static float DS, LEN, MU, MUX, CL, CD, PW, DRS;
static float *K, *UP, *LEFT, *RIGHT, *DR, *VS;
static const float PRE[NPRE] = {8, 20, 35, 55, 80, 110, 145, 185, 235, 300, 380}, EDGE[NEDGE] = {20, 55, 110, 185};

static inline float along(const float *a, float s) { float q = s / DS; if (q >= N) q -= N; int i = (int)q; float u = q - i; if (i >= N) i -= N; int j = i + 1 == N ? 0 : i + 1; return a[i] * (1 - u) + a[j] * u; } // 0 <= s < 2 laps
static inline int cell(float s) { int i = (int)(s / DS); return i >= N ? i - N : i; }
typedef struct { double s; float n, turn, v, k, steer, pedal, load, grip, power, aero; int off; } Car;
static inline float cl1(float x) { return x < -1 ? -1 : x > 1 ? 1 : x; }

static void step(Car *c, float steer, float pedal) {
  steer = cl1(steer); pedal = cl1(pedal);
  float v = c->v, cap = G + CL * c->aero * v * v, side = MU * c->grip * cap, mx = MUX * c->grip, most = fminf(1.0f / 11, side / fmaxf(v * v, 1));
  static float ease = 0; if (!ease) ease = 1 - expf(-DT / 0.1f);
  c->k += (steer * 1.12f * most - c->k) * ease;
  float load = v * v * fabsf(c->k) / side, scrub = 0;
  if (load > 1) { scrub = 25 * (load - 1); c->k /= load; load = 1; }
  float spare = sqrtf(1 - load * load), s = (float)fmod(c->s, LEN);
  float push = pedal > 0 ? fminf(pedal * mx * 0.62f * cap * spare, pedal * PW * c->power / fmaxf(v, 5)) : pedal * mx * cap * spare;
  float a = push - CD * c->aero * (DR[cell(s)] > 0.5f ? DRS : 1) * v * v - G * along(UP, s) - 0.15f - scrub;
  c->v = fmaxf(3, v + a * DT);
  float road = along(K, s), move = c->v * cosf(c->turn) / (1 - c->n * road), half = DT / 2; // the road's bend is read at the middle of the step
  float n = c->n + c->v * sinf(c->turn) * half, turn = c->turn + (c->v * c->k - road * move) * half, bend = along(K, s + move * half), go = c->v * cosf(turn) / (1 - n * bend);
  c->s += go * DT; c->n += c->v * sinf(turn) * DT; c->turn += (c->v * c->k - bend * go) * DT;
  c->steer = steer; c->pedal = pedal; c->load = load;
  s = (float)fmod(c->s, LEN);
  c->off = c->n > along(LEFT, s) || c->n < -along(RIGHT, s);
}
static inline float bendy(float k) { return copysignf(sqrtf(fabsf(k) * 20), k); }
static void sense(const Car *c, float *o) {
  float s = (float)fmod(c->s, LEN);
  o[0] = c->v / 90; o[1] = (along(LEFT, s) - c->n) / 10; o[2] = (along(RIGHT, s) + c->n) / 10; o[3] = sinf(c->turn) * 5;
  o[4] = (c->k > 0) - (c->k < 0); o[4] *= c->load; o[5] = c->pedal; o[6] = c->steer; o[7] = along(UP, s) * 10; o[8] = DR[cell(s)];
  int j = 9; for (int i = 0; i < NPRE; i++) o[j++] = bendy(along(K, s + PRE[i]));
  for (int i = 0; i < NEDGE; i++) { o[j++] = along(LEFT, s + EDGE[i]) / 10; o[j++] = along(RIGHT, s + EDGE[i]) / 10; }
  o[j++] = (c->grip - 1) * 4; o[j++] = (c->power - 1) * 4; o[j++] = (c->aero - 1) * 4;
}

// ---- networks: weights laid out exactly like Net in src/ppo.js (row = inputs then bias), run a batch at a time
#define IN (OBS + 1)
#define H1 (HID + 1)
#define SIZE(out) (IN * HID + H1 * HID + H1 * (out))
#define MUL(ta, tb, m, n, k, a, la, b, lb, beta, c, lc) cblas_sgemm(CblasRowMajor, ta, tb, m, n, k, 1, a, la, b, lb, beta, c, lc)
typedef struct { float h1[BATCH * H1], h2[BATCH * H1], out[BATCH * 2], d1[BATCH * HID], d2[BATCH * HID]; } Mem;
static void squash(float *h, int n) { int m = n * H1; vvtanhf(h, h, &m); for (int i = 0; i < n; i++) h[i * H1 + HID] = 1; }
static void fwd(const float *p, const float *x, int n, int outs, Mem *m) { // x rows end in a 1 for the bias
  const float *q = p + IN * HID, *r = q + H1 * HID;
  MUL(CblasNoTrans, CblasTrans, n, HID, IN, x, IN, p, IN, 0, m->h1, H1); squash(m->h1, n);
  MUL(CblasNoTrans, CblasTrans, n, HID, H1, m->h1, H1, q, H1, 0, m->h2, H1); squash(m->h2, n);
  MUL(CblasNoTrans, CblasTrans, n, outs, H1, m->h2, H1, r, H1, 0, m->out, outs);
}
static void bend(float *d, const float *h, int n) { for (int i = 0; i < n; i++) for (int j = 0; j < HID; j++) { float v = h[i * H1 + j]; d[i * HID + j] *= 1 - v * v; } }
static void back(const float *p, float *g, const float *x, int n, int outs, Mem *m, const float *d) {
  const float *q = p + IN * HID, *r = q + H1 * HID; float *gq = g + IN * HID, *gr = gq + H1 * HID;
  MUL(CblasTrans, CblasNoTrans, outs, H1, n, d, outs, m->h2, H1, 0, gr, H1);
  MUL(CblasNoTrans, CblasNoTrans, n, HID, outs, d, outs, r, H1, 0, m->d2, HID); bend(m->d2, m->h2, n);
  MUL(CblasTrans, CblasNoTrans, HID, H1, n, m->d2, HID, m->h1, H1, 0, gq, H1);
  MUL(CblasNoTrans, CblasNoTrans, n, HID, HID, m->d2, HID, q, H1, 0, m->d1, HID); bend(m->d1, m->h1, n);
  MUL(CblasTrans, CblasNoTrans, HID, IN, n, m->d1, HID, x, IN, 0, g, IN);
}
typedef struct { unsigned long long a; } Rng;
static inline float uni(Rng *r) { r->a ^= r->a << 13; r->a ^= r->a >> 7; r->a ^= r->a << 17; return (float)((r->a >> 40) / 16777216.0); }
static inline float gauss(Rng *r) { return sqrtf(-2 * logf(1 - uni(r) * 0.9999999f)) * cosf(6.2831853f * uni(r)); }

#define NP (SIZE(ACT) + SIZE(1) + ACT)
static float W[NP], M1[NP], M2[NP]; // actor, critic, spread
static float *ACTOR = W, *CRITIC = W + SIZE(ACT), *SPREAD = W + SIZE(ACT) + SIZE(1);
static float obs[TOTAL][IN], act[TOTAL][ACT], lp[TOTAL], rew[TOTAL], val[TOTAL], adv[TOTAL], ret[TOTAL]; static char end[TOTAL];
static Car cars[ENVS]; static int age[ENVS]; static Rng rngs[ENVS + 1];

#define POOL 512
static Car past[ENVS][8], pool[POOL]; static int pooled; // moments shortly before the agent's own crashes, to practise again
static void remember(int e) { if (age[e] % 15 == 0) past[e][(age[e] / 15) % 8] = cars[e]; }
static void crashed(int e) { int back = 2 + (int)(uni(&rngs[e]) * 5), i = age[e] / 15 - back; if (i >= 0) pool[pooled++ % POOL] = past[e][i % 8]; }
static int SOAKED; // SOAKED=1: more than half the stints are in heavy rain
static int RACE; // race driver: every stint has its own grip, power and wind, and they drift while it drives
// Race drivers never know exactly where they are, just as in the race itself (src/race.js), so they learn to leave a margin
static float err[ENVS], errv[ENVS], eye[ENVS], side[ENVS], aimed[ENVS];
static void look(int e, float *o) { Car q = cars[e]; if (RACE) { q.s += err[e]; if (q.s < 0) q.s += LEN; q.n -= side[e]; } sense(&q, o); }
static void blink(int e) { if (!RACE) return; Rng *r = &rngs[e]; errv[e] += (-errv[e] * 0.9f - err[e] * 0.5f) / 15 + gauss(r) * eye[e] * 0.24f; err[e] = fminf(3 * eye[e], fmaxf(-3 * eye[e], err[e] + errv[e] / 15)); if (uni(r) < 1 / 45.0f) aimed[e] = uni(r) < 0.5f ? 0 : (uni(r) - 0.5f) * 1.8f; float d = aimed[e] - side[e]; side[e] += fminf(0.14f, fmaxf(-0.14f, d)); }
// Wind has a strength and a direction, so it helps down one straight and takes downforce away at the end of the next.
static float base[ENVS], blow[ENVS], from[ENVS], gust[ENVS], *H;
static void windy(int e) { Rng *r = &rngs[e]; base[e] = 0.68f + 0.4f * uni(r); blow[e] = uni(r) < 0.25f ? 0 : 10 * uni(r); from[e] = 6.2832f * uni(r); gust[e] = 0; }
static void air(int e) { Rng *r = &rngs[e]; Car *c = &cars[e]; if (!RACE || c->grip == 1) return; base[e] = fminf(1.12f, fmaxf(0.62f, base[e] + 0.01f * gauss(r))); gust[e] = fminf(0.6f, fmaxf(-0.6f, gust[e] + (-gust[e] * 0.6f + (uni(r) - 0.5f) * 9) / 15));
  float f = c->v > 15 ? fminf(1.3f, fmaxf(0.7f, 1 + blow[e] * (1 + gust[e]) * cosf(H[cell(c->s)] + c->turn - from[e]) / c->v)) : 1; c->aero = base[e] * f * f; }
static void feel(int e) { Rng *r = &rngs[e]; Car *c = &cars[e]; if (RACE) { eye[e] = uni(r) < 0.1f ? 0 : 0.4f + 2.6f * uni(r); err[e] = gauss(r) * eye[e] * 0.7f; errv[e] = side[e] = aimed[e] = 0; } c->grip = c->power = c->aero = 1; if (!RACE || uni(r) < 0.25f) return; c->grip = 0.5f + 0.54f * sqrtf(uni(r)); if (SOAKED && uni(r) < 0.55f) c->grip = 0.46f + 0.26f * uni(r); c->power = 0.75f + 0.27f * sqrtf(uni(r)); windy(e); c->aero = base[e]; }
static void drift(int e) { Rng *r = &rngs[e]; Car *c = &cars[e]; if (!RACE || c->grip == 1) return; c->grip = fminf(1.05f, fmaxf(0.44f, c->grip + 0.004f * gauss(r))); air(e); }
static void restart(int e) { Rng *r = &rngs[e]; Car *c = &cars[e]; if (pooled > 64 && uni(r) < 0.35f) { *c = pool[(int)(uni(r) * (pooled < POOL ? pooled : POOL))]; if (uni(r) < 0.6f) c->v = fmaxf(8, c->v * (0.25f + 0.7f * uni(r))); /* some arrive slower, so it can find out that braking pays */ age[e] = 0; windy(e); return; } float s = uni(r) * LEN; memset(c, 0, sizeof *c); feel(e); c->s = s; c->n = (uni(r) - 0.5f) * 6; c->turn = (uni(r) - 0.5f) * 0.06f; c->v = VS[cell(s)] * (0.45f + 0.5f * uni(r)) * sqrtf(fminf(1, c->grip)); age[e] = 0; }
static float logp(const float *mean, const float *a, const float *sp) { float s = 0; for (int k = 0; k < ACT; k++) { float z = (a[k] - mean[k]) * expf(-sp[k]); s += -0.5f * z * z - sp[k] - 0.9189385f; } return s; }

static double lap(const float *actor, double *dist, float g) { // same procedure as flyingLap in src/f1.js
  Car c = {.s = 5, .v = 60, .grip = g, .power = 1, .aero = 1}; float o[IN]; o[OBS] = 1; static Mem m; double t = 0, start = 0;
  for (int i = 0; i < 60 * 400; i++) { if (i % EVERY == 0) { sense(&c, o); fwd(actor, o, 1, ACT, &m); } double was = c.s; step(&c, m.out[0], m.out[1]); t += 1.0 / 60;
    if (was < LEN && c.s >= LEN) start = t - (c.s - LEN) / (c.s - was) / 60; *dist = c.s; if (c.off) return 0; if (c.s >= 2 * LEN) return t - (c.s - 2 * LEN) / (c.s - was) / 60 - start; }
  return 0;
}
static void save(const char *dir, const char *name) { char f[512]; snprintf(f, sizeof f, "%s/%s.f32", dir, name); FILE *h = fopen(f, "wb"); fwrite(W, 4, NP, h); fclose(h); }

int main(int argc, char **v) {
  if (argc < 10) return 1;
  SOAKED = getenv("SOAKED") != 0; RACE = v[9][0] == '-'; // a minus sign on the crash cost trains the race driver
  setpriority(PRIO_PROCESS, 0, 5);
  FILE *f = fopen(v[1], "r"); float hd[9]; for (int i = 0; i < 9; i++) fscanf(f, "%f", &hd[i]);
  N = (int)hd[0]; DS = hd[1]; LEN = hd[2]; MU = hd[3]; MUX = hd[4]; CL = hd[5]; CD = hd[6]; PW = hd[7]; DRS = hd[8];
  float *b[6]; for (int j = 0; j < 6; j++) b[j] = malloc(N * 4); for (int i = 0; i < N; i++) for (int j = 0; j < 6; j++) fscanf(f, "%f", &b[j][i]); fclose(f);
  K = b[0]; UP = b[1]; LEFT = b[2]; RIGHT = b[3]; DR = b[4]; VS = b[5];
  H = malloc(N * 4); H[0] = 0; for (int i = 1; i < N; i++) H[i] = H[i - 1] + K[i - 1] * DS; // which way the road points, for the wind
  float wonder = getenv("CURIOUS") ? atof(getenv("CURIOUS")) : 0.4f; // exploration to start with
  const char *dir = v[2]; int seed = atoi(v[3]), rounds = atoi(v[4]); float lr0 = atof(v[5]), lr1 = atof(v[6]), gamma = atof(v[7]), ent = atof(v[8]), cost = fabs(atof(v[9])), lam = 0.95f, clip = 0.2f, rs = 0.45f * (1 - gamma);
  for (int i = 0; i <= ENVS; i++) { rngs[i].a = 0x9E3779B97F4A7C15ULL * (seed * 1000 + i + 1); for (int k = 0; k < 9; k++) uni(&rngs[i]); }
  Rng *R = &rngs[ENVS];
  { int in[3] = {OBS, HID, HID}; for (int net = 0; net < 2; net++) { float *p = net ? CRITIC : ACTOR; int out[3] = {HID, HID, net ? 1 : ACT}; for (int l = 0; l < 3; l++) for (int o = 0; o < out[l]; o++, p += in[l] + 1) for (int i = 0; i < in[l]; i++) p[i] = gauss(R) * (l < 2 ? 1.4f : net ? 1 : 0.01f) / sqrtf(in[l]); } SPREAD[0] = SPREAD[1] = -0.5f; }
  if (argc > 10) { FILE *h = fopen(v[10], "rb"); if (!h || fread(W, 4, NP, h) != NP) { puts("bad resume file"); return 1; } fclose(h); }
  for (int e = 0; e < ENVS; e++) restart(e);
  if (argc <= 10) save(dir, "r0");
  static int order[TOTAL]; static Mem ma, mc, mt; static float grad[NP], bx[BATCH][IN], da[BATCH * ACT], dc[BATCH], tail[ENVS][IN], late[TOTAL];
  long long steps = 0, opt = 0; double best = 1e9, next = 1; struct timespec t0, t1; clock_gettime(CLOCK_MONOTONIC, &t0);
  for (int round = 1; round <= rounds; round++) {
    float done = (float)(round - 1) / rounds, lr = lr0 + (lr1 - lr0) * done, low = logf(fmaxf(0.02f, wonder * powf(0.02f / wonder, done / 0.7f))); int crashes = 0; // curiosity fades on a schedule
    for (int t = 0; t < STEPS; t++) {
      float *x = obs[t * ENVS]; for (int e = 0; e < ENVS; e++) { look(e, obs[t * ENVS + e]); obs[t * ENVS + e][OBS] = 1; }
      fwd(ACTOR, x, ENVS, ACT, &ma); fwd(CRITIC, x, ENVS, 1, &mc); int any = 0;
      for (int e = 0; e < ENVS; e++) { int at = t * ENVS + e; Car *c = &cars[e]; float *mean = ma.out + e * ACT; val[at] = mc.out[e]; late[at] = 0;
        for (int k = 0; k < ACT; k++) act[at][k] = mean[k] + expf(SPREAD[k]) * gauss(&rngs[e]); lp[at] = logp(mean, act[at], SPREAD);
        remember(e); drift(e); blink(e); double was = c->s; for (int q = 0; q < EVERY && !c->off; q++) step(c, act[at][0], act[at][1]);
        rew[at] = (float)(c->s - was) * rs; age[e]++; int old = age[e] >= MAXSEC * 15; end[at] = c->off || old;
        if (c->off) { float hurt = c->v / 25; rew[at] -= cost * (0.5f + hurt * hurt) * rs; /* faster crashes hurt more */ crashes++; crashed(e); } else if (old) { late[at] = 1; any = 1; } look(e, tail[e]); tail[e][OBS] = 1; if (end[at]) restart(e); }
      if (any) { fwd(CRITIC, tail[0], ENVS, 1, &mt); for (int e = 0; e < ENVS; e++) if (late[t * ENVS + e]) rew[t * ENVS + e] += gamma * mt.out[e]; }
    }
    for (int e = 0; e < ENVS; e++) { look(e, tail[e]); tail[e][OBS] = 1; } fwd(CRITIC, tail[0], ENVS, 1, &mt);
    for (int e = 0; e < ENVS; e++) { float nx = mt.out[e], gae = 0; for (int t = STEPS - 1; t >= 0; t--) { int at = t * ENVS + e; float go = !end[at]; gae = rew[at] + gamma * nx * go - val[at] + gamma * lam * go * gae; adv[at] = gae; ret[at] = gae + val[at]; nx = val[at]; } }
    steps += TOTAL; double mean = 0, sq = 0; for (int i = 0; i < TOTAL; i++) mean += adv[i] / TOTAL; for (int i = 0; i < TOTAL; i++) sq += (adv[i] - mean) * (adv[i] - mean) / TOTAL; float mu = mean, sd = sqrt(sq) + 1e-6;
    for (int i = 0; i < TOTAL; i++) order[i] = i; int far = 0;
    for (int pass = 0; pass < PASSES && !far; pass++) { for (int i = TOTAL - 1; i > 0; i--) { int j = uni(R) * (i + 1), q = order[i]; order[i] = order[j]; order[j] = q; } double drift = 0;
      for (int s = 0; s < TOTAL; s += BATCH) {
        for (int i = 0; i < BATCH; i++) memcpy(bx[i], obs[order[s + i]], sizeof bx[0]);
        fwd(ACTOR, bx[0], BATCH, ACT, &ma); fwd(CRITIC, bx[0], BATCH, 1, &mc); float *gs = grad + SIZE(ACT) + SIZE(1); gs[0] = gs[1] = -ent;
        for (int i = 0; i < BATCH; i++) { int at = order[s + i]; float *m = ma.out + i * ACT, l = logp(m, act[at], SPREAD), ratio = expf(fminf(20, l - lp[at])), A = (adv[at] - mu) / sd; drift += ratio - 1 - (l - lp[at]);
          int stop = (A > 0 && ratio > 1 + clip) || (A < 0 && ratio < 1 - clip); float push = stop ? 0 : -ratio * A / BATCH;
          for (int k = 0; k < ACT; k++) { float is = expf(-SPREAD[k]), z = (act[at][k] - m[k]) * is; float wild = m[k] > 1.05f ? m[k] - 1.05f : m[k] < -1.05f ? m[k] + 1.05f : 0; da[i * ACT + k] = push * z * is + wild / BATCH; /* asking for 3x full throttle would hide every other choice from exploration */ gs[k] += push * (z * z - 1); } dc[i] = (mc.out[i] - ret[at]) / BATCH; }
        back(ACTOR, grad, bx[0], BATCH, ACT, &ma, da); back(CRITIC, grad + SIZE(ACT), bx[0], BATCH, 1, &mc, dc);
        opt++; float *g = grad; int a[4] = {0, SIZE(ACT), SIZE(ACT) + SIZE(1), NP}; float c1 = 1 - powf(0.9f, opt), c2 = 1 - powf(0.999f, opt);
        for (int p = 0; p < 3; p++) { double nn = 0; for (int i = a[p]; i < a[p + 1]; i++) nn += g[i] * g[i]; float sc = nn > 0.25 ? 0.5 / sqrt(nn) : 1, r = p == 1 ? fmaxf(lr, 3e-4f) : lr; for (int i = a[p]; i < a[p + 1]; i++) { float x = g[i] * sc; M1[i] = 0.9f * M1[i] + 0.1f * x; M2[i] = 0.999f * M2[i] + 0.001f * x * x; W[i] -= r * (M1[i] / c1) / (sqrtf(M2[i] / c2) + 1e-6f); } }
        for (int k = 0; k < ACT; k++) SPREAD[k] = fmaxf(low, fminf(0.3f, SPREAD[k])); }
      if (drift / TOTAL > 0.015) far = 1; }
    double dist, time = lap(ACTOR, &dist, 1), score = time; if (RACE && time) { double x, a = lap(ACTOR, &x, 0.85f), w = a ? lap(ACTOR, &x, 0.62f) : 0; score = w ? (time + a + w) / 3 : 0; } if (score && score < best) { best = score; save(dir, "best"); }
    if (round >= next || round == rounds) { char nm[32]; snprintf(nm, sizeof nm, "r%d", round); save(dir, nm); clock_gettime(CLOCK_MONOTONIC, &t1);
      printf("round %5d  %6.2fM decisions  crashes %4d  spread %.3f %.3f  reached %5.0f m  lap %7.3f  best %7.3f  (%.0fs)\n", round, steps / 1e6, crashes, expf(SPREAD[0]), expf(SPREAD[1]), dist, time, best > 1e8 ? 0 : best, (t1.tv_sec - t0.tv_sec) + (t1.tv_nsec - t0.tv_nsec) / 1e9); fflush(stdout); next = round < 12 ? round + 1 : ceil(round * 1.15); }
  }
  save(dir, "last"); return 0;
}
