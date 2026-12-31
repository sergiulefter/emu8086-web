code segment
s: cmp bx, offset b
push offset b
mov bl, a[si]
mov bl, b[si]
add w. [bx], offset b
mov bx, offset b
jmp t
t: ret
code ends
data segment
a db 1
b db 2
data ends
end s
