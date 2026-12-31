x equ 5
.model small
.stack
.data
a db x
b dw a
.code
s: mov ax, seg a
mov bx, b
mov al, a[1]
mov w. a, 5
mov cl, a[bx]
mov cx, b[si]

lea di, a
end s
