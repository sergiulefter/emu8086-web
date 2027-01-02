; MOV to a label writes to memory
org 100h
jmp s
t1 label byte
dw 1234h
m1: db 5,6
s:
mov t1, 300
mov t1, al
mov t1, ax
mov t1, ds
mov t1, offset t1
mov t1+1, 5
mov t1[bx], 5
mov t1[bx], ax
mov ax, t1[bx]
mov al, t1[bx]
mov m1, 7
mov m1, ax
mov s, 7
add ax, t1
ret
