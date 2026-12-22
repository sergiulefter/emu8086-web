org 100h
jmp s
bv db 1, 2
wv dw 3, 4
dv dd 5
s:
mov w. bv, al
mov word ptr bv, al
mov b. wv, ax
mov al, w. bv
mov ax, b. wv
mov w. bv+1, al
mov al, w. bv[1]
mov b. bv, al
mov ax, w. wv
mov w. wv[2], ax
mov w. bv, ax
mov al, b. wv
mov ax, b. dv
mov al, b. dv
mov dv, ax
mov b. dv, al
mov al, b. [102h]
mov w. [102h], al
mov b. [102h], ax
ret
