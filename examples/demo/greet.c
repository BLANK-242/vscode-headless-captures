#include <stdio.h>

int main(void) {
    char name[32];
    int age;
    printf("Your name: ");
    if (scanf("%31s", name) != 1) return 1;
    printf("Your age: ");
    if (scanf("%d", &age) != 1) {
        printf("Not a number.\n");
        return 2;
    }
    printf("Hello %s, next year you will be %d.\n", name, age + 1);
    return 0;
}
