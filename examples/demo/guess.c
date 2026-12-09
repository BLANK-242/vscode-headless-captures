#include <stdio.h>
#include <stdlib.h>

int main(int argc, char **argv) {
    int secret = argc > 1 ? atoi(argv[1]) : 42;
    int guess, tries = 0;
    do {
        printf("Guess (1-100): ");
        if (scanf("%d", &guess) != 1) return 1;
        tries++;
        if (guess < secret) printf("Higher!\n");
        else if (guess > secret) printf("Lower!\n");
    } while (guess != secret);
    printf("Found %d in %d tries.\n", secret, tries);
    return 0;
}
