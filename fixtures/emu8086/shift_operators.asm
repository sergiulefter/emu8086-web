org 100h
g equ 0000_0000_0000_1001b
mov ax, g << 3
mov ax, g << 9
mov ax, 8000h >> 3
mov ax, 1 + 2 << 3
mov ax, 1 << 2 + 1
mov ax, 2 * 3 << 1
mov ax, 1 << 2 * 2
mov ax, 1 | 2 << 1
mov ax, 6 & 3 << 1
mov ax, 1 << 2 << 3
mov ax, 0F0h>>4
mov ax, 1<<3
mov al, 1 << 3
dw 1 << 4
db 1 << 4
dw g << 1, 5
k equ 1 << 5
mov ax, k
m = 1 << 6
mov ax, m
add ax, 1 << 2
mov ax, 10 - 1 << 2
mov ax, 64 >> 2 << 1
mov ax, -8 >> 1
mov ax, [100h + 1 << 2]
mov [1 << 3], ax
ret
