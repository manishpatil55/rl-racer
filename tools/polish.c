// The last tenths. PPO teaches a driver from its own moment-to-moment rewards; this goes on from there with the plainest
// trial and error there is: change the whole brain a little, drive the lap, and lean towards the changes that were quicker.
// (An evolution strategy.) It sees nothing but its own lap time.
// clang -Ofast -mcpu=native -DACCELERATE_NEW_LAPACK -framework Accelerate tools/polish.c -o polish
// ./polish circuit.txt in.f32 out.f32 seed seconds [sigma] [step] [pairs]
#define main train_main
#include "train.c"
#undef main
#include <dispatch/dispatch.h>
#define A SIZE(ACT)
typedef struct { float w[A]; float rows[3][HID + 1][HID + 1]; } Brain;
static void think(const float *p, const float *x, float *out) {
  float h[HID + 1], g[HID + 1]; int m = HID;
  for (int o = 0; o < HID; o++, p += IN) { float s = 0; for (int i = 0; i < IN; i++) s += p[i] * x[i]; h[o] = s; } vvtanhf(h, h, &m); h[HID] = 1;
  for (int o = 0; o < HID; o++, p += H1) { float s = 0; for (int i = 0; i < H1; i++) s += p[i] * h[i]; g[o] = s; } vvtanhf(g, g, &m); g[HID] = 1;
  for (int o = 0; o < ACT; o++, p += H1) { float s = 0; for (int i = 0; i < H1; i++) s += p[i] * g[i]; out[o] = s; }
}
/** One flying lap from a saved approach, or the full procedure when from is null. A lap that leaves the road scores by how far it got. */
static double drive(const float *w, const Car *from, Car *approach) {
  Car c = {.s = 5, .v = 60, .grip = 1, .power = 1, .aero = 1}; if (from) c = *from; float o[IN], a[ACT] = {0}; o[OBS] = 1; double t = 0, start = 0;
  for (int i = 0; i < 60 * 400; i++) { if (i % EVERY == 0) { if (approach && c.s < LEN - 700) *approach = c; sense(&c, o); think(w, o, a); } double was = c.s; step(&c, a[0], a[1]); t += 1.0 / 60;
    if (was < LEN && c.s >= LEN) start = t - (c.s - LEN) / (c.s - was) / 60; if (c.off) return 1000 - c.s / 100; if (c.s >= 2 * LEN) return t - (c.s - 2 * LEN) / (c.s - was) / 60 - start; }
  return 2000;
}
typedef struct { double f; int i; } Rank; static int by(const void *a, const void *b) { double x = ((Rank *)a)->f, y = ((Rank *)b)->f; return (x > y) - (x < y); }
int main(int argc, char **v) {
  if (argc < 6) return 1; setpriority(PRIO_PROCESS, 0, 5);
  FILE *f = fopen(v[1], "r"); float hd[9]; for (int i = 0; i < 9; i++) fscanf(f, "%f", &hd[i]); N = (int)hd[0]; DS = hd[1]; LEN = hd[2]; MU = hd[3]; MUX = hd[4]; CL = hd[5]; CD = hd[6]; PW = hd[7]; DRS = hd[8];
  float *b[6]; for (int j = 0; j < 6; j++) b[j] = malloc(N * 4); for (int i = 0; i < N; i++) for (int j = 0; j < 6; j++) fscanf(f, "%f", &b[j][i]); fclose(f); K = b[0]; UP = b[1]; LEFT = b[2]; RIGHT = b[3]; DR = b[4]; VS = b[5];
  f = fopen(v[2], "rb"); if (!f || fread(W, 4, NP, f) != NP) return puts("bad brain"), 1; fclose(f);
  int seed = atoi(v[4]), P = argc > 8 ? atoi(v[8]) : 48; double secs = atof(v[5]); float sigma = argc > 6 ? atof(v[6]) : 0.004f, lr = argc > 7 ? atof(v[7]) : 0.001f;
  static float best[NP]; memcpy(best, W, sizeof W); Car at; double first = drive(W, 0, &at), top = first; { Car q = {.s = 5, .v = 60, .grip = 1, .power = 1, .aero = 1}; step(&q, 0, 0); } printf("start %.3f\n", first); if (first > 900) return 1;
  float (*eps)[A] = malloc(sizeof(float[A]) * P), (*try)[A] = malloc(sizeof(float[A]) * P * 2); double *score = malloc(sizeof(double) * P * 2); Rank *rk = malloc(sizeof(Rank) * P * 2); static float m1[A], m2[A]; double *scoreP = score; long laps = 0; struct timespec t0, t1; clock_gettime(CLOCK_MONOTONIC, &t0); double el = 0;
  for (int it = 1; el < secs; it++) { float left = 1 - el / secs, sg = sigma * (0.25f + 0.75f * left), rate = lr * (0.1f + 0.9f * left); Car *ap = &at;
    dispatch_apply(P * 2, dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^(size_t k) { int i = k / 2, sgn = k & 1 ? -1 : 1; Rng r = {0x9E3779B97F4A7C15ULL * ((unsigned long long)seed * 1000003ULL + (unsigned long long)it * 4099ULL + i + 1)}; for (int q = 0; q < 6; q++) uni(&r); float *w = try[k]; for (int j = 0; j < A; j++) { float e = gauss(&r); if (sgn > 0) eps[i][j] = e; w[j] = W[j] + sgn * sg * e; } scoreP[k] = drive(w, ap, 0); });
    laps += P * 2; for (int k = 0; k < P * 2; k++) rk[k] = (Rank){score[k], k}; qsort(rk, P * 2, sizeof(Rank), by); static float u[4096]; for (int r = 0; r < P * 2; r++) u[rk[r].i] = 0.5f - (float)r / (P * 2 - 1);
    static float g[A]; memset(g, 0, sizeof g); for (int i = 0; i < P; i++) { float d = u[i * 2] - u[i * 2 + 1]; for (int j = 0; j < A; j++) g[j] += d * eps[i][j]; }
    float c1 = 1 - powf(0.9f, it), c2 = 1 - powf(0.99f, it); for (int j = 0; j < A; j++) { float x = g[j] / P; m1[j] = 0.9f * m1[j] + 0.1f * x; m2[j] = 0.99f * m2[j] + 0.01f * x * x; W[j] += rate * (m1[j] / c1) / (sqrtf(m2[j] / c2) + 1e-6f); }
    for (int r = 0; r < 2; r++) if (rk[r].f < top + 0.05) { double full = drive(try[rk[r].i], 0, 0); if (full < top) { top = full; memcpy(best, W, sizeof W); memcpy(best, try[rk[r].i], sizeof(float[A])); } }
    double full = drive(W, 0, &at); if (full < top) { top = full; memcpy(best, W, sizeof W); } if (full > 900) memcpy(W, best, sizeof W), drive(W, 0, &at);
    clock_gettime(CLOCK_MONOTONIC, &t1); el = (t1.tv_sec - t0.tv_sec) + (t1.tv_nsec - t0.tv_nsec) / 1e9; if (it % 40 == 0) { printf("round %5d  %7ld laps  now %.3f  best %.3f  median try %.3f  (%.0fs)\n", it, laps, full, top, rk[P].f, el); fflush(stdout); } }
  f = fopen(v[3], "wb"); fwrite(best, 4, NP, f); fclose(f); printf("best %.3f after %ld laps\n", top, laps); return 0;
}
