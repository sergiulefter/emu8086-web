data segment
a db 1
b db 2
c db 3,0,0,0,0,0,0,0
e db 116 dup(0)
db 0
d db 4
data ends
code segment
s: cmp bx, offset b
add cx, offset b
push offset b
mov bl, a[si]
mov bl, b[si]
mov bl, c[bx+di]
mov bl, [bp+a]
mov bl, [bp+b]
add w. [bx], offset b
mov al, d[si]
mov al, d[si+1]
mov al, d[si-1]
cmp bx, offset d
cmp ax, offset b
lea si, b[di]
lea si, a[bx]
mov bx, offset t - offset s
add bx, offset t - offset s
imul b[si]
cmp b[si], 3
t: ret
code ends
end s
