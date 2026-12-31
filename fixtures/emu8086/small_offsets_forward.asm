jmp s
s: cmp bx, offset b
push offset b
mov bl, a[si]
mov bl, b[si]
add w. [bx], offset b
ret
a db 1
b db 2
