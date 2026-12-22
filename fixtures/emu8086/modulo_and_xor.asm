org 100h
mov ax, 17 % 5
mov ax, 6 ^ 3
mov ax, 7 ^ 3 & 1
mov ax, 1 | 6 ^ 7
mov ax, 1 ^ 2 | 3
mov ax, 10 % 4 * 3
mov ax, 3 * 10 % 4
mov ax, 1 + 7 % 4
mov ax, 1 << 7 % 4
mov ax, 3 ^ 1 << 1
mov ax, 4 ^ 1 + 1
mov ax, -7 % 3
mov ax, -1 ^ 1
mov ax, 100 / 7 % 4
mov al, 0F0h ^ 0FFh
mov ax,17%5
mov ax,6^3
k equ 17 % 5
mov cx, k
m = 5 ^ 1
mov cx, m
add bx, 9 % 5
mov cx, [bx + 7 % 4]
db 17 % 5, 5 ^ 1
dw 1234h ^ 0FFFFh, 1000 % 256
db 7 % 4 dup(1)
ret
