data segment
a dw 1
data ends
more segment
b db 2
more ends
code segment
start:
mov bx, data
mov cx, more
mov dx, seg b
mov w. es:[2], more
mov word ptr [bx], seg b
mov w. [bx+si+300], code
test ax, more
cmp ax, more
add ax, data
mov ax, code
mov ds, ax
ret
code ends
end start